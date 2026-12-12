function normalizeMobile(mobile) {
  const number = String(mobile || "").replace(/\D/g, "");

  if (!/^[6-9]\d{9}$/.test(number)) {
    throw new Error("Enter a valid 10-digit Indian mobile number.");
  }

  return number;
}

function mobileToAuthEmail(mobile) {
  const number = normalizeMobile(mobile);

  return `staff-${number}@mobiletouch.invalid`;
}

module.exports = {
  normalizeMobile,
  mobileToAuthEmail,
};