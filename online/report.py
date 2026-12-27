"""Tells Homebase that a helper in an online thread started or finished.

Runs as a hook in a claude.ai cloud thread. Writes one small file per helper to the branch
`homebase-helpers` of the repository the thread works in: its name, its state and the time. Nothing else.
Only for the repositories in `repositories.txt`, so it never writes to another one.
"""
import glob, hashlib, json, os, re, subprocess, sys, tempfile, time

BRANCH = "homebase-helpers"
KEEP = 24 * 3600


def git(repo, *args, env=None, text=None):
    done = subprocess.run(["git", "-C", repo, *args], input=text, capture_output=True, text=True, timeout=25,
                          env={**os.environ, "GIT_TERMINAL_PROMPT": "0", **(env or {})})
    if done.returncode:
        raise RuntimeError(done.stderr.strip()[-300:])
    return done.stdout.strip()


def allowed(repo):
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "repositories.txt"), encoding="utf8") as file:
        names = {line.strip().lower() for line in file if line.strip() and not line.startswith("#")}
    address = git(repo, "remote", "get-url", "origin").lower().rstrip("/").removesuffix(".git")
    return "/".join(re.split(r"[/:]", address)[-2:]) in names


def repositories(cwd, kind):
    """The one that has this helper's file first, then the one the thread stands in."""
    found = {os.path.dirname(path) for base in {cwd, os.path.dirname(cwd), "/home/user"} for path in [*glob.glob(f"{base}/.git"), *glob.glob(f"{base}/*/.git")]}
    return sorted(filter(allowed, found), key=lambda repo: (not os.path.exists(f"{repo}/.claude/agents/{kind}.md"), repo != cwd, repo))


def report(repo, name, entry):
    now = time.time()
    try:
        git(repo, "fetch", "--quiet", "--depth=1", "origin", f"refs/heads/{BRANCH}")
        parent = git(repo, "rev-parse", "FETCH_HEAD")
    except RuntimeError as problem:
        if "couldn't find remote ref" not in str(problem):
            raise
        parent = None
    entries = {}
    for line in git(repo, "ls-tree", "--name-only", parent).splitlines() if parent else []:
        try:
            old = json.loads(git(repo, "show", f"{parent}:{line}"))
            if now - old["at"] < KEEP:
                entries[line] = old
        except (ValueError, KeyError, TypeError):
            pass
    entries[name] = {**entries.get(name, {"started": int(now)}), **entry, "at": int(now)}
    tree = "".join(f"100644 blob {git(repo, 'hash-object', '-w', '--stdin', text=json.dumps(value))}\t{key}\n" for key, value in sorted(entries.items()))
    who = {f"GIT_{role}_{part}": value for role in ("AUTHOR", "COMMITTER") for part, value in (("NAME", "Homebase"), ("EMAIL", "homebase@localhost"))}
    commit = git(repo, "commit-tree", git(repo, "mktree", text=tree), *(["-p", parent] if parent else []), "-m", "Helpers [skip ci]", env=who)
    git(repo, "push", "--quiet", "origin", f"{commit}:refs/heads/{BRANCH}")


def main():
    data = json.load(sys.stdin)
    kind = re.sub(r"[^\w:. -]", "", data.get("agent_type") or "general-purpose")[:80]
    name = hashlib.sha256(f"{data['session_id']}/{data['agent_id']}".encode()).hexdigest()[:20] + ".json"
    entry = {"kind": kind, "state": "working" if data["hook_event_name"] == "SubagentStart" else "done"}
    for repo in repositories(data.get("cwd") or os.getcwd(), kind)[:1]:
        for attempt in range(5):
            try:
                return report(repo, name, entry)
            except RuntimeError as problem:  # Another helper was faster, so read again.
                print(problem, file=sys.stderr)
                time.sleep(attempt + 0.3)


if __name__ == "__main__":
    try:
        main()
    except Exception as problem:  # A signal that fails must never bother the thread.
        print(problem, file=sys.stderr)
