
const supabaseAdmin = require("./supabase");

const STAFF_ID = "add33dce-5ce1-4f36-8bfe-3518b94d4357";
const STAFF_EMAIL = "staff-9044522995@mobiletouch.invalid";

function hiddenInput(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      return reject(new Error("Run this script in an interactive terminal."));
    }

    process.stdout.write(prompt);
    let value = "";

    process.stdin.setRawMode(true);
    process.stdin.resume();

    function onData(key) {
      if (key.toString() === "\u0003") {
        cleanup();
        reject(new Error("Cancelled."));
      } else if (key.toString() === "\r" || key.toString() === "\n") {
        cleanup();
        process.stdout.write("\n");
        resolve(value);
      } else if (key.toString() === "\u007f" || key.toString() === "\b") {
        value = value.slice(0, -1);
      } else {
        value += key.toString();
      }
    }

    function cleanup() {
      process.stdin.removeListener("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    }

    process.stdin.on("data", onData);
  });
}

async function main() {
  try {
    const { data, error } =
      await supabaseAdmin.auth.admin.getUserById(STAFF_ID);

    if (error) throw error;

    if (!data.user || data.user.email !== STAFF_EMAIL) {
      throw new Error("Staff account verification failed.");
    }

    const password = await hiddenInput("Enter new password: ");

    if (password.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }

    const confirm = await hiddenInput("Confirm new password: ");

    if (password !== confirm) {
      throw new Error("Passwords do not match.");
    }

    const { error: updateError } =
      await supabaseAdmin.auth.admin.updateUserById(
        STAFF_ID,
        { password }
      );

    if (updateError) throw updateError;

    console.log("Testing Staff password reset successful.");
  } catch (error) {
    console.error("Password reset failed:", error.message);
    process.exitCode = 1;
  }
}

main();
