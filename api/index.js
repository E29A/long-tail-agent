// Vercel serverless entry: all /api/* routes delegate to the shared handler.
module.exports = require('../server').handler;
