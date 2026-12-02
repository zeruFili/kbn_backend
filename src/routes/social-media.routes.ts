import { Router } from "express";
import {
  authenticate,
  requireActiveUser,
  optionalAuthenticate,
} from "../middlewares/auth.middleware";
import { socialMediaController } from "../controllers/social-media.controller";

const router = Router();

router.get("/", optionalAuthenticate, (req, res, next) =>
  socialMediaController.findAll(req, res, next)
);

router.get(
  "/owner/:ownerType/:ownerId",
  optionalAuthenticate,
  (req, res, next) => socialMediaController.findByOwner(req, res, next)
);

router.get("/:id", optionalAuthenticate, (req, res, next) =>
  socialMediaController.findById(req, res, next)
);

router.post("/", authenticate, requireActiveUser, (req, res, next) =>
  socialMediaController.create(req, res, next)
);

router.put(
  "/owner/:ownerType/:ownerId",
  authenticate,
  requireActiveUser,
  (req, res, next) => socialMediaController.upsertForOwner(req, res, next)
);

router.patch("/:id", authenticate, requireActiveUser, (req, res, next) =>
  socialMediaController.update(req, res, next)
);

router.delete("/:id", authenticate, requireActiveUser, (req, res, next) =>
  socialMediaController.remove(req, res, next)
);

router.delete(
  "/owner/:ownerType/:ownerId/:platform",
  authenticate,
  requireActiveUser,
  (req, res, next) =>
    socialMediaController.removeByOwnerAndPlatform(req, res, next)
);

export default router;
