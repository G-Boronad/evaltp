function readEnv(key, fallback = '') {
  const val = import.meta.env?.[key];
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed || fallback;
}

export function getPrivacyConfig() {
  const timeoutRaw = Number(readEnv('VITE_INACTIVITY_TIMEOUT_MIN', '30'));
  const inactivityTimeoutMin =
    Number.isFinite(timeoutRaw) && timeoutRaw >= 0 ? Math.floor(timeoutRaw) : 30;

  return {
    controllerName: readEnv(
      'VITE_CONTROLLER_NAME',
      "Non renseigné (configurer VITE_CONTROLLER_NAME dans .env)"
    ),
    controllerAddress: readEnv('VITE_CONTROLLER_ADDRESS', ''),
    dpoEmail: readEnv('VITE_DPO_EMAIL', ''),
    legalBasis: readEnv(
      'VITE_LEGAL_BASIS',
      "Mission d'intérêt public (Art. 6.1.e du RGPD — évaluation pédagogique des enseignements)"
    ),
    hostingLocation: readEnv(
      'VITE_HOSTING_LOCATION',
      "Serveur auto-hébergé par l'établissement ou l'enseignant (UE)"
    ),
    retentionPeriod: readEnv(
      'VITE_RETENTION_PERIOD',
      "Fin de l'année universitaire (suppression après report dans l'ENT officiel et expiration du délai de recours)"
    ),
    inactivityTimeoutMin,
  };
}
