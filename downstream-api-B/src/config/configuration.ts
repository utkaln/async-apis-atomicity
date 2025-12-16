export default () => ({
  app: {
    port: parseInt(process.env.PORT || '3001', 10),
    nodeEnv: process.env.NODE_ENV || 'development',
  },
  upstream: {
    callbackUrl:
      process.env.UPSTREAM_CALLBACK_URL ||
      'http://localhost:3000/api/v1/callback',
    timeout: parseInt(process.env.UPSTREAM_TIMEOUT || '30000', 10),
  },
});
