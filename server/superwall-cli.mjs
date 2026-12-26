// Runs Superwall's own command line tool. superwall-account.ts starts it.
process.defaultApp = true; // Inside Electron the tool would otherwise read its words one place off.
const { main } = await import("@superwall/cli");
await main();
