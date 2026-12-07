import {
  EnvironmentInjector,
  Injectable,
  inject,
  runInInjectionContext,
} from '@angular/core';
import { BehaviorSubject, Subscription, filter, firstValueFrom } from 'rxjs';
import {
  Firestore,
  doc,
  docData,
  increment,
  updateDoc,
} from '@angular/fire/firestore';
import { AuthService } from './auth.service';
import { ADS_CONFIG } from '../config/ads.config';
import { getTodayKey } from '../utils/daily-reward-streak.util';

/*
 * Tipo di rewarded, usato per i limiti giornalieri:
 * - continue: "riprova/cambia domanda" dopo un errore e "+5 secondi" (contano insieme);
 * - coins: +10 TurtleCoins (home, shop, modale monete insufficienti del quiz);
 * - life: +1 vita (home, shop, modale vite finite);
 * - bonus: raddoppi e premi gia' limitati di loro (daily reward, level-up,
 *   ruota, missioni, sfida giornaliera, XP fine quiz). Solo tetto complessivo.
 */
export type RewardedAdKind = 'continue' | 'coins' | 'life' | 'bonus';

type LimitedRewardedAdKind = keyof typeof ADS_CONFIG.limits.dailyPerKind;

// Campo users/{uid}.adLimits: contatori del giorno dateKey.
interface UserAdLimitsData {
  dateKey: string;
  total: number;
  continue: number;
  coins: number;
  life: number;
  bonus: number;
}

const EMPTY_COUNTS: Omit<UserAdLimitsData, 'dateKey'> = {
  total: 0,
  continue: 0,
  coins: 0,
  life: 0,
  bonus: 0,
};

/*
 * Contatori giornalieri dei rewarded video, salvati su Firestore
 * (users/{uid}.adLimits) cosi' reinstallare l'app non li azzera. Il controllo
 * e' lato client come il resto dell'economia: serve a non generare volumi
 * anomali di impressioni verso AdMob, non come difesa da un client modificato.
 *
 * Il giorno viene sempre confrontato con quello corrente al momento della
 * lettura: un dateKey vecchio nel documento vale come contatori a zero,
 * anche se l'app resta aperta a cavallo della mezzanotte.
 */
@Injectable({
  providedIn: 'root',
})
export class RewardedAdLimitsService {
  private firestore = inject(Firestore);
  private injector = inject(EnvironmentInjector);
  private auth = inject(AuthService);

  private userSub?: Subscription;
  private limitsSub?: Subscription;
  private uid: string | null = null;

  // null finche' il documento dell'utente corrente non e' stato letto.
  private limitsSubject = new BehaviorSubject<UserAdLimitsData | null>(null);

  constructor() {
    this.listenToUserLimits();
  }

  private listenToUserLimits() {
    this.userSub = this.auth.user$.subscribe((user) => {
      this.limitsSub?.unsubscribe();
      this.limitsSubject.next(null);
      this.uid = user?.uid ?? null;

      if (!user) return;

      const userRef = doc(this.firestore, `users/${user.uid}`);

      this.limitsSub = this.runFirestore(() => docData(userRef)).subscribe(
        (profile) => {
          const raw = (profile as { adLimits?: Partial<UserAdLimitsData> })
            ?.adLimits;

          this.limitsSubject.next(this.normalize(raw));
        },
      );
    });
  }

  // Video ancora disponibili oggi per un tipo (tiene conto anche del tetto complessivo).
  getRemaining(kind: RewardedAdKind): number {
    const counts = this.getTodayCounts();
    const totalLeft = ADS_CONFIG.limits.dailyTotal - counts.total;

    if (kind === 'bonus') return Math.max(0, totalLeft);

    const kindLeft =
      ADS_CONFIG.limits.dailyPerKind[kind as LimitedRewardedAdKind] -
      counts[kind];

    return Math.max(0, Math.min(totalLeft, kindLeft));
  }

  // Tetto giornaliero del tipo, per i contatori mostrati in UI (es. "2/3 oggi").
  getDailyLimit(kind: LimitedRewardedAdKind): number {
    return ADS_CONFIG.limits.dailyPerKind[kind];
  }

  canWatch(kind: RewardedAdKind): boolean {
    return this.getRemaining(kind) > 0;
  }

  /*
   * Registra un rewarded effettivamente mostrato (impressione AdMob), anche
   * se chiuso prima del premio. updateDoc con increment() invece di una
   * transazione: la scrittura si applica subito alla cache locale (latency
   * compensation), quindi un secondo tap immediato vede gia' il contatore
   * aggiornato senza aspettare il server.
   */
  async recordAdShown(kind: RewardedAdKind): Promise<void> {
    const uid = this.uid;

    if (!uid) return;

    const current = await this.waitForLimits();

    // Documento mai letto (es. offline): meglio non contare che azzerare i contatori di oggi.
    if (!current || uid !== this.uid) return;

    const todayKey = getTodayKey();
    const userRef = doc(this.firestore, `users/${uid}`);

    // Primo video del giorno (o contatori di un giorno precedente): riparte da zero.
    if (current.dateKey !== todayKey) {
      await this.runFirestore(() =>
        updateDoc(userRef, {
          adLimits: {
            dateKey: todayKey,
            ...EMPTY_COUNTS,
            total: 1,
            [kind]: 1,
          },
        }),
      );
      return;
    }

    await this.runFirestore(() =>
      updateDoc(userRef, {
        'adLimits.total': increment(1),
        [`adLimits.${kind}`]: increment(1),
      }),
    );
  }

  private getTodayCounts(): Omit<UserAdLimitsData, 'dateKey'> {
    const current = this.limitsSubject.value;

    if (!current || current.dateKey !== getTodayKey()) return EMPTY_COUNTS;

    return current;
  }

  // Aspetta la prima lettura del documento (max 3s), per non azzerare i contatori di oggi.
  private async waitForLimits(): Promise<UserAdLimitsData | null> {
    if (this.limitsSubject.value) return this.limitsSubject.value;

    return Promise.race([
      firstValueFrom(
        this.limitsSubject.pipe(
          filter((limits): limits is UserAdLimitsData => limits !== null),
        ),
      ),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
  }

  private normalize(raw?: Partial<UserAdLimitsData>): UserAdLimitsData {
    const count = (value: unknown) =>
      typeof value === 'number' && value > 0 ? value : 0;

    return {
      dateKey: typeof raw?.dateKey === 'string' ? raw.dateKey : '',
      total: count(raw?.total),
      continue: count(raw?.continue),
      coins: count(raw?.coins),
      life: count(raw?.life),
      bonus: count(raw?.bonus),
    };
  }

  private runFirestore<T>(operation: () => T): T {
    return runInInjectionContext(this.injector, operation);
  }
}
