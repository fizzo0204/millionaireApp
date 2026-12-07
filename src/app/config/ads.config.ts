export const ADS_CONFIG = {
  banner: {
    adId: 'ca-app-pub-8570204656148700/5403854545',
  },

  rewarded: {
    adId: 'ca-app-pub-8570204656148700/7822848339',

    /*
     * Tempi del flusso rewarded (vedi AdsService.runRewardedAd()). Nessuno di
     * questi limita la durata dell'annuncio una volta mostrato: un annuncio
     * reale (video + schermata finale/playable) puo' superare il minuto.
     */
    // Tetto al solo caricamento (prepareRewardVideoAd).
    loadTimeoutMs: 30000,
    // Tetto tra la richiesta di show e l'evento Showed.
    showStartTimeoutMs: 15000,
    // Attesa del Rewarded se arriva dopo il Dismissed (alcuni adapter di mediazione).
    rewardGraceMs: 1500,
    // Intervallo del watchdog che rileva un Dismissed perso (app tornata attiva).
    watchdogIntervalMs: 2000,
    // Letture "app attiva" consecutive prima che il watchdog chiuda il flusso.
    watchdogActiveChecks: 2,
  },

  /*
   * Unita' di test ufficiali Google, usate al posto di quelle reali nelle
   * build di sviluppo (environment.production === false). Le prove da
   * Android Studio non generano cosi' impressioni/clic reali, che AdMob
   * conta come traffico non valido (blocco annunci di ~30 giorni a
   * novembre 2026). La build di produzione usa sempre gli ID reali sopra.
   */
  testAdIds: {
    banner: 'ca-app-pub-3940256099942544/9214589741',
    rewarded: 'ca-app-pub-3940256099942544/5224354917',
  },

  /*
   * Limiti giornalieri sui rewarded (vedi RewardedAdLimitsService). Introdotti
   * dopo il blocco AdMob per traffico non valido: con pochi utenti, un singolo
   * giocatore che guarda molti video in un giorno (16 il 04/11/2026 contro i
   * 1-4 abituali) basta a far scattare il limite. I contatori si azzerano a
   * mezzanotte (ora locale). Da alzare quando gli utenti crescono.
   */
  limits: {
    // Tetto complessivo, qualunque tipo di video (inclusi i raddoppi una tantum).
    dailyTotal: 10,
    // Tetti per tipo; i video 'bonus' (raddoppi, ruota, missioni) hanno solo il tetto complessivo.
    dailyPerKind: {
      continue: 5,
      coins: 3,
      life: 3,
    },
    // Video "continua"/"+5 secondi" per singolo livello (o run di sfida giornaliera).
    continuePerLevel: 1,
  },
};
