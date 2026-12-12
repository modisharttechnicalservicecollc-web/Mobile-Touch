const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateBody } = require("../middleware/validateBody");
const { resetBusinessDataSchema } = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");

const RESET_CONFIRMATION = "RESET ALL BUSINESS DATA";

router.post(
  "/business-data",
  authenticate({ roles: ["owner"] }),
  validateBody(resetBusinessDataSchema),
  async (req, res) => {
    try {
      if (req.validatedBody.confirmation !== RESET_CONFIRMATION) {
        return sendError(res, {
          status: 400,
          message: "The confirmation phrase does not match.",
        });
      }

      const { data, error } = await supabaseAdmin.rpc("reset_business_data", {
        p_actor_user_id: req.profile.id,
      });
      if (error) throw error;

      return sendSuccess(res, {
        message: "Business data reset completed.",
        data: { deleted: data },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Business data could not be reset. No success was reported.",
        logLabel: "Business data reset failed:",
        error,
      });
    }
  }
);

module.exports = router;
