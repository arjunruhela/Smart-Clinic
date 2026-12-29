const mongoose = require('mongoose');

mongoose.set('strictQuery', true);

async function connectDB(uri) {
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri);
  // Unique indexes enforce the booking rules, so they must exist before traffic is served.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

module.exports = { connectDB, disconnectDB: () => mongoose.disconnect() };
