import mongoose from "mongoose";

const { Schema } = mongoose;
const options = { timestamps: true };
const model = (name, fields, settings = options) =>
  mongoose.model(name, new Schema(fields, settings));
const owner = { type: Schema.Types.ObjectId, ref: "User", required: true };
const record = new Schema(
  {
    id: { type: String, required: true },
    date: String,
  },
  { _id: false, strict: false },
);
const pantryRecord = new Schema(
  {
    id: { type: String, required: true },
    foodId: { type: String, required: true },
    quantity: { type: Number, min: 0, required: true },
    unit: {
      type: String,
      enum: ["g", "ml", "piece", "kg", "l"],
      required: true,
    },
    expiry: String,
  },
  { _id: false, strict: false },
);
const notification = new Schema(
  {
    id: { type: String, required: true },
    date: String,
    title: String,
    text: String,
    destination: { type: String, enum: ["planner", "profile"] },
    read: { type: Boolean, default: false },
  },
  { _id: false },
);
const profile = new Schema(
  {
    firstName: String,
    lastName: String,
    birthDate: String,
    sex: String,
    height: Number,
    weight: Number,
    startingWeight: Number,
    targetWeight: Number,
    goal: String,
    targetDate: String,
    activity: String,
    diet: String,
    kitchenTools: { type: [String], default: undefined },
    allergies: [String],
    dislikes: String,
    budget: Number,
    stores: [String],
    storePolicy: String,
    checkinFrequency: String,
    checkinDay: String,
    monthlyDay: Number,
    stepGoal: Number,
    professionalGuidance: String,
    avatar: String,
    autoTargets: Boolean,
  },
  { _id: false },
);
const targets = new Schema(
  {
    calories: Number,
    protein: Number,
    carbs: Number,
    fat: Number,
  },
  { _id: false },
);

export const User = model("User", {
  firstName: { type: String, required: true },
  lastName: { type: String, default: "" },
  email: { type: String, required: true, unique: true },
  username: { type: String, required: true, unique: true },
  usernameChangedAt: Date,
  usernameChangePurchase: new Schema({
    purchasedAt: Date,
    amountCents: Number, // Legacy checkout records keep their original units.
    amountMillimes: Number,
    currency: String,
  }, { _id: false }),
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["user", "admin"], default: "user" },
  status: {
    type: String,
    enum: ["active", "suspended", "deleted"],
    default: "active",
  },
  demo: { type: Boolean, default: false },
  subscription: new Schema({
    id: { type: String, enum: ["monthly", "yearly", "lifetime"] },
    amountMillimes: Number,
    currency: String,
    startedAt: Date,
    expiresAt: Date,
    autoRenew: Boolean,
    endedAt: Date,
  }, { _id: false }),
  adultConfirmedAt: Date,
  termsAcceptedVersion: String,
  termsAcceptedAt: Date,
  exportPurchase: new Schema({
    purchasedAt: Date,
    amountCents: Number, // Legacy checkout records keep their original units.
    amountMillimes: Number,
    currency: String,
  }, { _id: false }),
  credentialVersion: { type: Number, default: 0 },
  passwordVersion: { type: Number, default: 0 },
  resetDigest: { type: String, select: false },
  resetExpiry: { type: Date, select: false },
});

// Keep each member's personal records together so a receipt and its pantry change
// can succeed in the same atomic write on standalone local MongoDB.
export const Journal = model("Journal", {
  owner: { ...owner, unique: true },
  revision: { type: Number, default: 0 },
  onboarded: { type: Boolean, default: false },
  onboardingDraft: { type: Schema.Types.Mixed, default: undefined },
  profile: { type: profile, default: null },
  targets: { type: targets, default: null },
  planNeedsReview: { type: Boolean, default: false },
  logs: [record],
  mealReviews: [record],
  activities: [record],
  stepLogs: [record],
  progress: [record],
  pantry: [pantryRecord],
  plan: [record],
  planHistory: [record],
  shopping: { type: Schema.Types.Mixed, default: null },
  shoppingHistory: [Schema.Types.Mixed],
  targetHistory: [record],
  goalHistory: [record],
  notifications: [notification],
  favorites: [String],
  // Keep recipe notes in each member's journal.
  recipeNotes: [record],
  shoppingChecks: [record],
  savedMeals: [record],
  recipeVariations: [record],
  displayedBadges: { type: [String], default: null },
  progression: { type: Schema.Types.Mixed, default: undefined },
});

// Each signed-in session has its own database record.
export const Session = model("Session", {
  owner: { ...owner, index: true },
  digest: { type: String, unique: true, required: true },
  credentialVersion: { type: Number, required: true },
  // Let MongoDB remove expired session records using a TTL index.
  expires: { type: Date, expires: 0, required: true },
  device: String,
  location: String,
});

export const Store = model("Store", {
  name: { type: String, required: true, unique: true },
  country: { type: String, default: "Tunisia" },
});
export const Product = model("Product", {
  sourceId: { type: String, unique: true, required: true },
  store: { type: String, required: true, index: true },
  name: { type: String, required: true, index: true },
  category: String,
  raw: Schema.Types.Mixed,
  source: Schema.Types.Mixed,
  price: Schema.Types.Mixed,
  observedPrice: Schema.Types.Mixed,
  referencePrice: Schema.Types.Mixed,
  priceOverride: Schema.Types.Mixed,
  displayOverride: Schema.Types.Mixed,
  priceHistory: [Schema.Types.Mixed],
  active: { type: Boolean, default: true },
});
export const Recipe = model("Recipe", {
  recipeId: { type: String, unique: true, required: true },
  name: { type: String, required: true },
  mealType: { type: String, index: true },
  raw: Schema.Types.Mixed,
  source: Schema.Types.Mixed,
  contentVersion: String,
  reviewStatus: { type: String, default: "draft" },
  reviewHistory: [Schema.Types.Mixed],
  active: { type: Boolean, default: true },
});
export const IngredientLink = model("IngredientLink", {
  key: { type: String, unique: true, required: true },
  ingredientId: { type: String, index: true, required: true },
  unit: String,
  basis: String,
  status: String,
  candidates: [Schema.Types.Mixed],
  reviewedCandidates: [Schema.Types.Mixed],
});
export const PhotoFile = model("PhotoFile", {
  owner: { ...owner, index: true },
  id: { type: String, required: true, unique: true },
  kind: { type: String, enum: ["avatar", "progress", "meal"], required: true },
  bytes: Number,
  width: Number,
  height: Number,
  content: { type: Buffer, required: true, select: false },
});
export const Report = model("Report", {
  owner,
  subject: { type: String, required: true },
  recipeId: String,
  reason: { type: String, required: true },
  status: {
    type: String,
    enum: ["open", "resolved", "dismissed"],
    default: "open",
    index: true,
  },
  notes: String,
});
const aiUsage = new Schema(
  {
    owner,
    date: { type: String, required: true },
    count: Number,
    expires: { type: Date, expires: 0, required: true },
  },
  options,
);
// Allow one daily usage counter per account.
aiUsage.index({ owner: 1, date: 1 }, { unique: true });
export const AiUsage = mongoose.model("AiUsage", aiUsage);
// Group the Coach history by account.
export const CoachThread = model("CoachThread", {
  owner: { ...owner, unique: true },
  entries: [
    new Schema(
      {
        topic: String,
        topicKey: String,
        answer: String,
        provider: String,
        date: Date,
      },
      { _id: false },
    ),
  ],
});
