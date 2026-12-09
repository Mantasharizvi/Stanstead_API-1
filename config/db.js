import mongoose from "mongoose";

/*
 * Connects to MongoDB. Retries a few times so the API can start
 * while the database is still waking up (Atlas / Docker).
 */
const connectDB = async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const conn = await mongoose.connect(process.env.MONGO_URI);
      console.log(`MongoDB connected: ${conn.connection.host}`);
      return conn;
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
};

export default connectDB;
