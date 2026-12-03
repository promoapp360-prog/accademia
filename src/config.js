// Configurazione da variabili d'ambiente (su Replit: schermata Secrets).
// Nessun valore segreto ha un default nel codice.
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  return {
    nodeEnv,
    isProd: nodeEnv === 'production',
    // Nelle pubblicazioni Replit lo schema viene sincronizzato da Publish.
    platformManagedSchema: env.REPLIT_DEPLOYMENT === '1' && env.REPLIT_DATABASE_MIGRATIONS !== 'app',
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
    stripeConfigured: Boolean(env.STRIPE_SECRET_KEY),
    paypalConfigured: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET),
    // Pagamenti online: attivi solo con chiavi del cliente + approvazione esplicita PAYMENTS_ENABLED=1
    payments: {
      enabled: env.PAYMENTS_ENABLED === '1',
      stripe: env.STRIPE_SECRET_KEY && env.PAYMENTS_ENABLED === '1' ? {
        secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
        testMode: env.STRIPE_SECRET_KEY.startsWith('sk_test_'), apiBase: env.STRIPE_API_BASE || 'https://api.stripe.com',
      } : null,
      paypal: env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYMENTS_ENABLED === '1' ? {
        clientId: env.PAYPAL_CLIENT_ID, secret: env.PAYPAL_CLIENT_SECRET, testMode: env.PAYPAL_ENV !== 'live',
        apiBase: env.PAYPAL_API_BASE || (env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com'),
      } : null,
      // Simulatore interno: solo per prove, MAI in produzione
      simulation: env.PAYMENTS_SIMULATION === '1' && nodeEnv !== 'production',
    },
    maxUploadBytes: parseInt(env.MAX_UPLOAD_MB || '8', 10) * 1024 * 1024,
  };
}
