import mongoose from "mongoose";

export async function openDatabase(uri, { dbName } = {}) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, dbName });
}
