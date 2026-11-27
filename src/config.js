// Configurazione da variabili d'ambiente (su Replit: schermata Secrets).
// Nessun valore segreto ha un default nel codice.
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  return {
    nodeEnv,
    isProd: nodeEnv === 'production',
    port: parseInt(env.PORT || '5000', 10),
    databaseUrl: env.DATABASE_URL || '',
    // Se impostato a 1 i cookie vengono marcati Secure (consigliato dietro HTTPS, es. Replit)
    secureCookies: env.COOKIE_SECURE ? env.COOKIE_SECURE === '1' : nodeEnv === 'production',
    trustProxy: env.TRUST_PROXY !== '0',
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    adminPassword: env.ADMIN_PASSWORD || '',
    // Integrazioni: restano disattivate finché non vengono configurate
    smtpConfigured: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD && env.SMTP_FROM),
    // L'invio reale richiede ANCHE l'approvazione esplicita: EMAIL_SENDING_ENABLED=1
    emailEnabled: Boolean(env.SMTP_HOST && env.SMTP_FROM && env.EMAIL_SENDING_ENABLED === '1' && (env.SMTP_USER ? env.SMTP_PASSWORD : env.SMTP_ALLOW_INSECURE === '1')),
    smtp: {
      host: env.SMTP_HOST || '', port: parseInt(env.SMTP_PORT || '587', 10), secure: env.SMTP_SECURE === '1',
      user: env.SMTP_USER || '', password: env.SMTP_PASSWORD || '', from: env.SMTP_FROM || '', fromName: env.SMTP_FROM_NAME || 'Mary Beauty Expert Academy',
      allowInsecure: env.SMTP_ALLOW_INSECURE === '1',
    },
    stripeConfigured: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
    paypalConfigured: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET),
    maxUploadBytes: parseInt(env.MAX_UPLOAD_MB || '8', 10) * 1024 * 1024,
  };
}
