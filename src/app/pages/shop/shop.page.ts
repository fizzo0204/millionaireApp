import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { AlertController, IonicModule } from '@ionic/angular';
import { Observable, Subscription } from 'rxjs';
import {
  ChestCinematicComponent,
  ChestCinematicPhase,
} from 'src/app/components/chest-cinematic/chest-cinematic.component';

import { AdsService } from 'src/app/services/ads.service';
import { CoinsService } from 'src/app/services/coins.service';
import { LivesService } from 'src/app/services/lives';
import { LIVES_CONFIG } from 'src/app/config/lives.config';
import { PurchasesService } from 'src/app/services/purchases.service';
import {
  AnteprimaForziere,
  PurchaseGrantPendingError,
  ShopService,
  TipoForziere,
} from 'src/app/services/shop.service';
import { RewardedAdLimitsService } from 'src/app/services/rewarded-ad-limits.service';

@Component({
  selector: 'app-shop',
  standalone: true,
  imports: [IonicModule, CommonModule, ChestCinematicComponent],
  templateUrl: './shop.page.html',
  styleUrls: ['./shop.page.scss'],
})
export class ShopPage implements OnInit, OnDestroy {
  private livesSub?: Subscription;
  private destroyed = false;

  coinRewardPulse = false;
  coinsLoading = false;
  lifeLoading = false;
  lifeRecoveredPulse = false;

  chestLoading: TipoForziere | null = null;

  showPurchaseRewardCinematic = false;
  purchaseRewardCinematicPhase: ChestCinematicPhase = 'opening';

  readonly purchaseChestImage = 'assets/ui/epic-chest-reward.webp';
  readonly coinIconPath = 'assets/ui/coin-turtle.webp';

  purchaseRewardTitle = '';
  purchaseRewardIcon = this.coinIconPath;
  purchaseRewardLabel = '';
  purchaseRewardAvatarImage = '';
  purchaseRewardAvatarLabel = '';

  purchasePreview: AnteprimaForziere | null = null;
  purchaseAvatarRows: string[] = [];

  private purchaseConfirmResolver?: (value: boolean) => void;
  private previousLives?: number;

  readonly maxLives = LIVES_CONFIG.maxLives;

  coins$: Observable<number>;
  lives$: Observable<number>;
  livesCountdown$: Observable<string>;

  constructor(
    private ads: AdsService,
    private coinsService: CoinsService,
    private livesService: LivesService,
    private shopService: ShopService,
    private purchasesService: PurchasesService,
    private alertController: AlertController,
    readonly adLimits: RewardedAdLimitsService,
  ) {
    this.coins$ = this.coinsService.coins$;
    this.lives$ = this.livesService.lives$;
    this.livesCountdown$ = this.livesService.countdown$;
  }

  ngOnInit(): void {
    this.livesSub = this.lives$.subscribe((lives) => {
      if (this.previousLives !== undefined && lives > this.previousLives) {
        this.triggerLifePulse();
      }

      this.previousLives = lives;
    });

    this.riscattaAcquistiSospesi();
  }

  // Recupera eventuali forzieri pagati in una sessione precedente ma mai
  // accreditati (es. app chiusa o Firestore irraggiungibile subito dopo il
  // pagamento). Mostra la cinematica premio per ognuno recuperato.
  private async riscattaAcquistiSospesi(): Promise<void> {
    try {
      const recuperati = await this.shopService.riscattaAcquistiSospesi();

      for (const risultato of recuperati) {
        // La pagina puo' essere stata distrutta (navigazione via) mentre
        // questa riconciliazione era ancora in corso: il premio e' comunque
        // gia' sul profilo, non ha senso continuare a preparare cinematiche
        // che nessuno vedra'.
        if (this.destroyed) return;

        this.triggerCoinPulse();

        await this.mostraPremioForziere(
          risultato.titolo,
          risultato.coins,
          risultato.xp,
          risultato.avatar?.label,
          risultato.avatar?.icon,
          risultato.fallbackUsato,
        );
      }
    } catch (error) {
      console.error('Errore riconciliazione acquisti sospesi:', error);
    }
  }

  // Avvia il flusso di acquisto del forziere selezionato.
  async compraForziere(tipo: TipoForziere): Promise<void> {
    if (this.chestLoading || this.coinsLoading || this.lifeLoading) return;

    this.chestLoading = tipo;

    try {
      const anteprima = await this.shopService.preparaAnteprimaForziere(tipo);
      const confermato = await this.mostraConfermaForziere(anteprima);

      if (!confermato) return;

      const esitoAcquisto = await this.purchasesService.purchaseProduct(
        anteprima.config.productId,
      );

      // Annullamento utente (chiusura del dialog di pagamento): flusso
      // normale, nessun errore da mostrare.
      if (esitoAcquisto.status === 'cancelled') return;

      if (esitoAcquisto.status === 'error') {
        await this.mostraErroreAcquisto(esitoAcquisto.message);
        return;
      }

      try {
        const risultato = await this.shopService.riscattaForzierePagato(
          tipo,
          esitoAcquisto.transactionIdentifier,
        );

        this.triggerCoinPulse();

        await this.mostraPremioForziere(
          anteprima.config.titolo,
          risultato.coins,
          risultato.xp,
          risultato.avatar?.label,
          risultato.avatar?.icon,
          risultato.fallbackUsato,
        );
      } catch (grantError) {
        if (grantError instanceof PurchaseGrantPendingError) {
          // Il pagamento è già andato a buon fine: non è un errore da far
          // ripagare, solo l'accredito da completare (vedi
          // riscattaAcquistiSospesi, richiamato alla riapertura dello shop).
          await this.mostraPremioInSospeso();
          return;
        }

        throw grantError;
      }
    } catch (error) {
      console.error('Errore acquisto forziere:', error);
      await this.mostraErroreAcquisto();
    } finally {
      this.chestLoading = null;
    }
  }

  // Mostra la modale custom prima del pagamento.
  private async mostraConfermaForziere(
    anteprima: AnteprimaForziere,
  ): Promise<boolean> {
    this.purchasePreview = anteprima;
    this.purchaseAvatarRows = this.getRigheAvatarAnteprima(anteprima);

    return new Promise<boolean>((resolve) => {
      this.purchaseConfirmResolver = resolve;
    });
  }

  // Conferma l'acquisto dalla modale custom.
  confermaAcquistoModale(): void {
    this.purchaseConfirmResolver?.(true);
    this.chiudiModaleAcquisto();
  }

  // Annulla l'acquisto dalla modale custom.
  annullaAcquistoModale(): void {
    this.purchaseConfirmResolver?.(false);
    this.chiudiModaleAcquisto();
  }

  // Chiude e pulisce la modale custom.
  private chiudiModaleAcquisto(): void {
    this.purchasePreview = null;
    this.purchaseAvatarRows = [];
    this.purchaseConfirmResolver = undefined;
  }

  // Crea le righe testuali per avatar garantito o coins sostitutive.
  private getRigheAvatarAnteprima(anteprima: AnteprimaForziere): string[] {
    if (!anteprima.haAvatarGarantito) {
      return [];
    }

    if (anteprima.usaFallbackCoins) {
      return [
        'Hai già tutti gli avatar disponibili.',
        'Riceverai monete bonus al posto dell’avatar.',
      ];
    }

    const tipoAvatar =
      anteprima.config.avatarSource === 'epic' ? 'Epico' : 'Daily';

    return [
      `1 Avatar ${tipoAvatar} non posseduto`,
      `Disponibili: ${anteprima.avatarDisponibili}/${anteprima.avatarTotali}`,
    ];
  }

  // Mostra la cinematica del premio ricevuto dopo l'acquisto.
  private async mostraPremioForziere(
    titolo: string,
    coins: number,
    xp: number,
    avatarLabel?: string,
    avatarImage?: string,
    fallbackUsato = false,
  ): Promise<void> {
    /*
     * Il premio (coins/xp/avatar) e' gia' stato accreditato su Firestore a
     * questo punto: se la pagina e' stata distrutta nel frattempo (l'utente
     * ha navigato via durante il grant) non c'e' nessun impatto economico,
     * semplicemente non mostriamo una cinematica che nessuno vedrebbe.
     */
    if (this.destroyed) return;

    this.purchaseRewardTitle = titolo;
    this.purchaseRewardIcon = this.coinIconPath;

    this.purchaseRewardAvatarImage = avatarImage ?? '';
    this.purchaseRewardAvatarLabel = avatarLabel ?? '';

    const rewards = [`+${coins} TurtleCoins`, `+${xp} XP`];

    if (fallbackUsato) {
      rewards.push('Monete bonus per avatar già posseduti');
    }

    this.purchaseRewardLabel = rewards.join(' • ');
    this.purchaseRewardCinematicPhase = 'opening';
    this.showPurchaseRewardCinematic = true;

    await this.playPurchaseRewardCinematic();
  }

  // Gestisce le tre fasi della cinematica condivisa.
  private async playPurchaseRewardCinematic(): Promise<void> {
    await this.wait(1600);

    if (!this.showPurchaseRewardCinematic) return;

    this.purchaseRewardCinematicPhase = 'flash';

    await this.wait(650);

    if (!this.showPurchaseRewardCinematic) return;

    this.purchaseRewardCinematicPhase = 'reward';
  }

  // Chiude la cinematica e ripulisce tutti i dati del premio.
  closePurchaseRewardCinematic(): void {
    if (this.purchaseRewardCinematicPhase !== 'reward') return;

    this.showPurchaseRewardCinematic = false;
    this.purchaseRewardCinematicPhase = 'opening';

    this.purchaseRewardTitle = '';
    this.purchaseRewardIcon = this.coinIconPath;
    this.purchaseRewardLabel = '';
    this.purchaseRewardAvatarImage = '';
    this.purchaseRewardAvatarLabel = '';
  }

  // Mostra un avviso quando il pagamento è riuscito ma l'accredito è ancora in sospeso.
  private async mostraPremioInSospeso(): Promise<void> {
    // Vedi commento in mostraPremioForziere(): niente overlay su una pagina
    // che l'utente ha gia' lasciato.
    if (this.destroyed) return;

    const alert = await this.alertController.create({
      header: 'Pagamento riuscito',
      message:
        'Il premio non è stato ancora assegnato per un problema di connessione. Verrà accreditato automaticamente: riapri lo shop tra poco per riceverlo.',
      buttons: ['Ok'],
      cssClass: 'shop-alert',
    });

    await alert.present();
  }

  // Mostra una modale generica in caso di errore acquisto.
  private async mostraErroreAcquisto(message?: string): Promise<void> {
    // Vedi commento in mostraPremioForziere(): niente overlay su una pagina
    // che l'utente ha gia' lasciato.
    if (this.destroyed) return;

    const alert = await this.alertController.create({
      header: 'Acquisto non completato',
      message:
        message ??
        'Si è verificato un problema durante l’acquisto. Riprova tra poco.',
      buttons: ['Ok'],
      cssClass: 'shop-alert',
    });

    await alert.present();
  }

  async watchCoinsAd(): Promise<void> {
    if (this.coinsLoading || this.lifeLoading || this.chestLoading) return;

    this.coinsLoading = true;

    try {
      const reward = await this.ads.showRewardedAd('coins');

      if (reward) {
        await this.coinsService.addCoins(10);
        this.triggerCoinPulse();
      }
    } catch (error) {
      console.error('Errore rewarded ad monete:', error);
    } finally {
      this.coinsLoading = false;
    }
  }

  triggerCoinPulse(): void {
    this.coinRewardPulse = true;

    setTimeout(() => {
      this.coinRewardPulse = false;
    }, 900);
  }

  async watchLifeAd(): Promise<void> {
    if (this.lifeLoading || this.coinsLoading || this.chestLoading) return;

    if (this.livesService.getLives() >= this.maxLives) {
      return;
    }

    this.lifeLoading = true;

    try {
      const reward = await this.ads.showRewardedAd('life');

      if (reward) {
        await this.livesService.addLife(1);
      }
    } catch (error) {
      console.error('Errore rewarded ad vita:', error);
    } finally {
      this.lifeLoading = false;
    }
  }

  triggerLifePulse(): void {
    this.lifeRecoveredPulse = true;

    setTimeout(() => {
      this.lifeRecoveredPulse = false;
    }, 900);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.livesSub?.unsubscribe();

    /*
     * Evitiamo di lasciare aperta una Promise se il componente viene
     * distrutto mentre la conferma dell'acquisto è ancora visibile.
     */
    this.purchaseConfirmResolver?.(false);
    this.purchaseConfirmResolver = undefined;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
