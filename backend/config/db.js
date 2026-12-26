import dns from 'node:dns';
import mongoose from 'mongoose';

let dbState = 'not_configured';

// On some Windows setups Node.js defaults to 127.0.0.1 for c-ares DNS,
// which refuses SRV queries required by mongodb+srv:// Atlas URIs.
export function ensureSrvDns(uri) {
  if (uri?.startsWith('mongodb+srv://') && dns.getServers().includes('127.0.0.1')) {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }
}

export async function connectDB() {
  const uri = process.env.MONGODB_URI?.trim();

  if (!uri) {
    dbState = 'not_configured';
    console.log('MONGODB_URI is not set. Running without a database connection.');
    return false;
  }

  try {
    ensureSrvDns(uri);
    dbState = 'connecting';
    await mongoose.connect(uri, {
      dbName: 'twiggy_genie',
    });
    dbState = 'connected';
    console.log(`Connected to MongoDB (db: ${mongoose.connection.name}).`);
    return true;
  } catch (error) {
    dbState = 'error';
    console.error('MongoDB connection failed:', error.message);
    return false;
  }
}

export function getDBStatus() {
  const readyState = mongoose.connection.readyState;

  if (!process.env.MONGODB_URI?.trim()) {
    return 'not_configured';
  }

  switch (readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    case 0:
    default:
      return dbState === 'error' ? 'error' : 'disconnected';
  }
}
