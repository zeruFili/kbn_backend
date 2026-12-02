import { Router } from "express";
import {
  authenticate,
  authorize,
  requireActiveUser,
  optionalAuthenticate,
} from "../middlewares/auth.middleware";
import { UserRole } from "../enums/user-role.enum";
import { professionalProfileController } from "../controllers/professional-profile.controller";
import { createUploadFieldsMiddleware } from "../utils/upload.utils";

const router = Router();

const professionalUploadMiddleware = createUploadFieldsMiddleware({
  fields: [
    { name: "profile_image_url", maxCount: 1 },
    { name: "profile_image", maxCount: 1 },
    { name: "profileImage", maxCount: 1 },
    { name: "avatar", maxCount: 1 },
    { name: "image", maxCount: 1 },
    { name: "license_document_url", maxCount: 1 },
    { name: "license_document", maxCount: 1 },
    { name: "license", maxCount: 1 },
  ],
  subfolder: "professionals",
  allowAnyTypeFields: ["license_document_url", "license_document", "license"],
});

// Listing and details
router.get("/", optionalAuthenticate, (req, res, next) =>
  professionalProfileController.findAll(req, res, next)
);

router.get(
  "/my-profile",
  authenticate,
  requireActiveUser,
  (req, res, next) =>
    professionalProfileController.findMyProfile(req, res, next)
);

router.get("/:id", optionalAuthenticate, (req, res, next) =>
  professionalProfileController.findById(req, res, next)
);

// Creation
router.post(
  "/",
  authenticate,
  requireActiveUser,
  professionalUploadMiddleware,
  (req, res, next) => professionalProfileController.create(req, res, next)
);

// Editable field updates (owner or admin)
router.patch(
  "/:id",
  authenticate,
  requireActiveUser,
  professionalUploadMiddleware,
  (req, res, next) => professionalProfileController.update(req, res, next)
);

router.put(
  "/:id",
  authenticate,
  requireActiveUser,
  professionalUploadMiddleware,
  (req, res, next) => professionalProfileController.update(req, res, next)
);

// Admin-only status and featuring management
router.patch(
  "/:id/status",
  authenticate,
  authorize(UserRole.Admin),
  (req, res, next) => professionalProfileController.updateStatus(req, res, next)
);

router.patch(
  "/:id/featured",
  authenticate,
  authorize(UserRole.Admin),
  (req, res, next) =>
    professionalProfileController.updateFeatured(req, res, next)
);

// Deletion (owner or admin)
router.delete("/:id", authenticate, requireActiveUser, (req, res, next) =>
  professionalProfileController.remove(req, res, next)
);

// Nested social media routes for a professional profile
router.get("/:id/social-media", optionalAuthenticate, (req, res, next) =>
  professionalProfileController.getSocialMedia(req, res, next)
);

router.post(
  "/:id/social-media",
  authenticate,
  requireActiveUser,
  (req, res, next) =>
    professionalProfileController.addOrUpdateSocialMedia(req, res, next)
);

router.delete(
  "/:id/social-media/:platform",
  authenticate,
  requireActiveUser,
  (req, res, next) =>
    professionalProfileController.removeSocialMedia(req, res, next)
);

export default router;
