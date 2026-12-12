const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess } = require("../utils/apiResponse");

router.get("/", authenticate({ roles: ["owner", "admin", "staff"], allowNative: true }), async (req, res) => {
  return sendSuccess(res, {
    message: "Profile loaded.",
    data: {
      profile: {
        full_name: req.profile.full_name,
        role: req.profile.role,
        branch_id: req.profile.branch_id,
        is_active: req.profile.is_active,
      },
    },
  });
});

module.exports = router;
