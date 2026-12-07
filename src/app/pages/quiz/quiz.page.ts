import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AlertController, IonicModule, Platform } from '@ionic/angular';
import { ActivatedRoute, Router } from '@angular/router';
import { App as CapacitorApp } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import type { Subscription } from 'rxjs';
import { UserStatsService } from 'src/app/services/user-stats.service';
import { ProgressService } from 'src/app/services/progress.service';
import { QuestionsService } from 'src/app/services/questions.service';
import { QuestionModel } from 'src/app/models/question.model';
import { CoinsService } from 'src/app/services/coins.service';
import { LivesService } from 'src/app/services/lives';
import { GameLoaderComponent } from 'src/app/components/game-loader/game-loader.component';
import {
  ChestCinematicComponent,
  ChestCinematicPhase,
} from 'src/app/components/chest-cinematic/chest-cinematic.component';
import { AuthService } from 'src/app/services/auth.service';
import { firstValueFrom } from 'rxjs';
import { HapticsService } from 'src/app/services/haptics.service';
import { HelpModel, HelpId } from 'src/app/models/help.model';
import { HELPS } from 'src/app/data/helps.data';
import { DifficultyId } from 'src/app/models/difficulty.model';
import { AudioService } from 'src/app/services/audio';
import { USER_STATS_CONFIG } from 'src/app/config/user-stats.config';
import { DailyEventsService } from 'src/app/services/daily-events.service';
import { DAILY_EVENTS_CONFIG } from 'src/app/config/daily-events.config';
import { ARCADE_CONFIG } from 'src/app/config/arcade.config';
import { NavigationTransitionService } from 'src/app/services/navigation-transition.service';
import { QuizAiutiTimerService } from 'src/app/services/quiz-aiuti-timer.service';
import { QuizCompletamentoService } from 'src/app/services/quiz-completamento.service';
import { QuizVideoRewardService } from 'src/app/services/quiz-video-reward.service';
import { RewardedAdLimitsService } from 'src/app/services/rewarded-ad-limits.service';
import { ADS_CONFIG } from 'src/app/config/ads.config';
import {
  QuizScalataService,
  RisultatoCompletamentoScalata,
} from 'src/app/services/quiz-scalata.service';

@Component({
  selector: 'app-quiz',
  standalone: true,
  imports: [
    CommonModule,
    IonicModule,
    GameLoaderComponent,
    ChestCinematicComponent,
  ],
  templateUrl: './quiz.page.html',
  styleUrls: ['./quiz.page.scss'],
})
export class QuizPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private questionsService = inject(QuestionsService);
  private coinsService = inject(CoinsService);
  private livesService = inject(LivesService);
  private progressService = inject(ProgressService);
  private userStatsService = inject(UserStatsService);
  private auth = inject(AuthService);
  private haptics = inject(HapticsService);
  private audioService = inject(AudioService);
  private dailyEventsService = inject(DailyEventsService);
  private navigation = inject(NavigationTransitionService);
  private quizAiutiTimerService = inject(QuizAiutiTimerService);
  private quizCompletamentoService = inject(QuizCompletamentoService);
  private quizVideoRewardService = inject(QuizVideoRewardService);
  private quizScalataService = inject(QuizScalataService);
  private platform = inject(Platform);
  private alertController = inject(AlertController);
  readonly adLimits = inject(RewardedAdLimitsService);

  private appStateListener?: PluginListenerHandle;
  private backButtonSub?: Subscription;

  adInProgress = false;
  /*
   * Video "continua"/"+5 secondi" gia' usati nel livello corrente (o nella
   * run di sfida giornaliera). Tetto in ADS_CONFIG.limits.continuePerLevel:
   * prima si poteva guardare un video ad ogni errore, all'infinito, ed e'
   * il flusso che ha generato il picco di impressioni del blocco AdMob.
   * Azzerato solo all'inizio di un nuovo livello/run, non al "riprova".
   */
  private continueAdsUsedInLevel = 0;
  private lifeLostForLeaving = false;
  private navigatingAway = false;
  private destroyed = false;
  private questionEntranceTimer?: ReturnType<typeof setTimeout>;
  private nextQuestionTimer?: ReturnType<typeof setTimeout>;
  private wrongModalTimer?: ReturnType<typeof setTimeout>;
  levelAlreadyCompleted = false;
  rewardDoubleLoading = false;
  rewardDoubled = false;
  dailyChallengeMode = false;
  arcadeMode = false;
  dailyChallengeRewardCoins = 0;
  dailyChallengeRewardAlreadyClaimed = false;
  arcadeRewardCoins = 0;
  arcadeRewardXp = 0;
  arcadeChestRewardCoins = 0;
  arcadeChestRewardXp = 0;
  arcadeRewardHasBonus = false;
  arcadeTransitionVisible = false;
  arcadeTransitionReady = false;
  arcadeTransitionFrom = 1;
  arcadeTransitionTo = 2;
  showArcadeChestRewardModal = false;
  arcadeChestCinematicPhase: ChestCinematicPhase = 'opening';

  readonly arcadeChestImage = 'assets/ui/epic-chest-reward.webp';
  readonly arcadeChestRewardIcon = 'assets/ui/coin-turtle.webp';

  difficultyId: DifficultyId = 'easy';
  categoryTitle = 'Quiz';
  categoryIcon = '❓';
  difficultyTitle = 'Easy';
  difficultyIcon = '⭐';
  categoryId = '';
  rewardMessage = '';
  rewardUnlockedMessage = '';

  timeLeft = 15;
  readonly maxTime = 15;
  audiencePercentages = [15, 20, 50, 15];
  levelNumber = 1;
  displayLevelNumber = 1;
  totalLevels = 0;
  numeroLivelloSuccessivoDiretto: number | null = null;
  mostraPulsanteLivelloSuccessivo = false;
  difficultyLevelNumbers: number[] = [];
  currentIndex = 0;
  correctAnswers = 0;
  wrongAnswers = 0;
  rewardXp = 0;
  readonly xpPerQuestion = USER_STATS_CONFIG.xpPerCorrectAnswer;
  neededCoins = 0;
  selectedAnswerIndex: number | null = null;
  hiddenAnswers: number[] = [];

  questions: QuestionModel[] = [];
  usedHelps: HelpId[] = [];
  helpAnimation: HelpId | null = null;

  // Stati grafici dedicati agli effetti WOW degli aiuti.
  questionTransition: 'idle' | 'leaving' | 'entering' = 'idle';
  fiftyAnimatingAnswers: number[] = [];
  audienceReveal = false;
  helpResultAnimating = false;
  questionEntryActive = false;
  answersEntryActive = false;

  loading = true;
  answered = false;
  isCorrect = false;
  showWrongModal = false;
  showTimeModal = false;
  showCoinsModal = false;
  showAudienceHint = false;
  showExitModal = false;
  showRewardModal = false;
  switchingQuestion = false;

  coins$ = this.coinsService.coins$;
  lives$ = this.livesService.lives$;

  private trackedDailyQuestionIndexes = new Set<number>();

  helps: HelpModel[] = [...HELPS];

  async ngOnInit() {
    this.audioService.suspendMusicForGame();

    const cleanUrl = this.router.url.split('?')[0];

    this.dailyChallengeMode = cleanUrl.startsWith('/daily-challenge');
    this.arcadeMode = cleanUrl.startsWith('/arcade/play');

    if (this.dailyChallengeMode) {
      this.setupDailyChallengeLabels();
      await this.dailyEventsService.trackDailyChallengeStarted();
    } else if (this.arcadeMode) {
      await this.setupArcadeLabels();
    } else {
      this.categoryId = this.route.snapshot.paramMap.get('categoryId') || '';
      this.difficultyId =
        (this.route.snapshot.paramMap.get('difficultyId') as DifficultyId) ||
        'easy';
      this.levelNumber = Number(
        this.route.snapshot.paramMap.get('levelNumber') || 1,
      );

      this.setupLabels();
      const canProceed = await this.setupLevelProgress();

      if (!canProceed) return;
    }

    await this.listenToAppState();
    this.listenToHardwareBackButton();
    await this.loadQuestions();
  }

  ionViewWillEnter() {
    this.audioService.suspendMusicForGame();
  }

  // Ritorna false se il livello/difficoltà richiesti sono bloccati (es. link diretto costruito a mano):
  // in quel caso reindirizza invece di avviare comunque il quiz.
  private async setupLevelProgress(): Promise<boolean> {
    const user = await firstValueFrom(this.auth.user$);

    const [difficultyLevelNumbers, completedLevelNumbers, difficultyUnlocked] =
      await Promise.all([
        this.questionsService.getDifficultyLevelNumbers(
          this.categoryId,
          this.difficultyId,
        ),
        user
          ? this.progressService.getCompletedLevelNumbers(
              user.uid,
              this.categoryId,
              this.difficultyId,
            )
          : Promise.resolve([] as number[]),
        user
          ? this.progressService.isDifficultyUnlocked(
              user.uid,
              this.categoryId,
              this.difficultyId,
            )
          : Promise.resolve(true),
      ]);

    this.difficultyLevelNumbers = difficultyLevelNumbers;
    this.levelAlreadyCompleted = completedLevelNumbers.includes(
      this.levelNumber,
    );

    const currentLevelIndex = this.difficultyLevelNumbers.indexOf(
      this.levelNumber,
    );

    /*
     * LevelsPage/DifficultyPage impediscono di navigare verso un livello o
     * una difficolta' bloccati, ma QuizPage stessa non ricontrollava nulla:
     * un link diretto (o un URL costruito a mano) raggiungeva comunque il
     * quiz. Stessa logica di sblocco di LevelsPage: il primo livello e'
     * sempre sbloccato, gli altri solo se il precedente e' completato.
     * currentLevelIndex -1 (numero livello inesistente nella difficolta')
     * conta come bloccato.
     */
    const levelUnlocked =
      currentLevelIndex === 0 ||
      (currentLevelIndex > 0 &&
        completedLevelNumbers.includes(
          this.difficultyLevelNumbers[currentLevelIndex - 1],
        ));

    if (!difficultyUnlocked || !levelUnlocked) {
      await this.navigation.navigateByUrl(
        `/levels/${this.categoryId}/${this.difficultyId}`,
      );
      return false;
    }

    this.totalLevels = this.difficultyLevelNumbers.length;
    this.displayLevelNumber =
      currentLevelIndex >= 0 ? currentLevelIndex + 1 : this.levelNumber;

    this.aggiornaPulsanteLivelloSuccessivo(currentLevelIndex);

    return true;
  }

  /**
   * Calcola se nella modale premio possiamo mostrare il tasto
   * per passare direttamente al livello successivo.
   * Il tasto resta nascosto su sfida giornaliera, scalata e ultimo livello della difficoltà.
   */
  private aggiornaPulsanteLivelloSuccessivo(currentLevelIndex: number) {
    const prossimoLivello =
      currentLevelIndex >= 0
        ? this.difficultyLevelNumbers[currentLevelIndex + 1]
        : null;

    this.numeroLivelloSuccessivoDiretto = prossimoLivello ?? null;

    this.mostraPulsanteLivelloSuccessivo =
      !this.dailyChallengeMode &&
      !this.arcadeMode &&
      this.numeroLivelloSuccessivoDiretto !== null;
  }

  ionViewWillLeave() {
    this.stopTimer();
    void this.audioService.resumeMusicAfterGame();
  }

  async loadQuestions() {
    this.loading = true;

    const questionsPromise = this.getQuestionsForCurrentMode();
    const minLoaderMs = this.arcadeMode
      ? 360
      : this.dailyChallengeMode
        ? 520
        : 650;

    const [questions] = await Promise.all([
      questionsPromise,
      this.wait(minLoaderMs),
    ]);

    /*
     * Se l'utente preme "indietro" mentre siamo ancora in questa finestra di
     * caricamento (this.loading e' vero, goBack() imposta navigatingAway e
     * naviga via subito), questa promise pendente completava comunque e
     * avviava startCurrentQuestion() -> startTimer()/audio - servizi singleton
     * globali - sulla pagina gia' abbandonata. Bug reale trovato il
     * 2026-08-20.
     */
    if (this.navigatingAway) return;

    this.questions = questions;
    this.trackedDailyQuestionIndexes.clear();

    this.loading = false;

    this.currentIndex = 0;
    this.correctAnswers = 0;
    this.wrongAnswers = 0;

    if (this.questions.length === 0) {
      this.stopTimer();
      return;
    }

    this.startCurrentQuestion();
  }

  private async getQuestionsForCurrentMode(): Promise<QuestionModel[]> {
    if (this.dailyChallengeMode) {
      return this.questionsService.getRandomActiveQuestions(
        DAILY_EVENTS_CONFIG.dailyChallengeQuestionCount,
        DAILY_EVENTS_CONFIG.dailyChallengeDifficulty,
      );
    }

    if (this.arcadeMode) {
      return this.getArcadeQuestion();
    }

    return this.questionsService.getQuestions(
      this.categoryId,
      this.difficultyId,
      this.levelNumber,
      1,
    );
  }

  private async getArcadeQuestion(): Promise<QuestionModel[]> {
    const user = await firstValueFrom(this.auth.user$);
    const selection =
      await this.quizScalataService.recuperaDomandaScalata(user);

    if (!selection) {
      const arcade = user
        ? await this.userStatsService.getArcadeData(user.uid)
        : this.userStatsService.defaultArcade;

      this.displayLevelNumber = arcade.currentLevel;
      this.totalLevels =
        await this.quizScalataService.recuperaTotaleLivelliScalata();
      return [];
    }

    this.displayLevelNumber = selection.livelloScalata;
    this.totalLevels = selection.totaleLivelli;
    this.difficultyId = selection.idDifficolta;
    this.levelNumber = selection.numeroLivello;
    this.difficultyTitle = this.getDifficultyTitle(selection.idDifficolta);
    this.difficultyIcon = this.getDifficultyIcon(selection.idDifficolta);

    return [selection.domanda];
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async listenToAppState() {
    this.appStateListener = await CapacitorApp.addListener(
      'appStateChange',
      async ({ isActive }) => {
        if (!isActive) {
          await this.handleAppBackgrounded();
        }
      },
    );
  }

  /*
   * Senza questo handler il tasto back fisico Android fa un pop diretto
   * della history (comportamento di default di Ionic), bypassando
   * showExitModal e la conseguente perdita di una vita: un modo concreto
   * per abbandonare un livello/quiz a meta' senza mai pagarne il costo.
   * Priorita' 10 per intercettare l'evento prima del default di Ionic
   * (registrato a priorita' 0). Registrato solo mentre la pagina e' viva
   * (rimosso in ngOnDestroy), quindi non tocca il comportamento del back
   * fisico altrove nell'app.
   */
  private listenToHardwareBackButton(): void {
    this.backButtonSub = this.platform.backButton.subscribeWithPriority(
      10,
      () => this.handleHardwareBackButton(),
    );
  }

  private handleHardwareBackButton(): void {
    if (this.showExitModal) {
      this.closeExitModal();
      return;
    }

    /*
     * Le altre modali (risposta sbagliata, tempo scaduto, monete
     * insufficienti, premio, transizione/forziere Scalata) si chiudono solo
     * dai loro bottoni dedicati: il bottone "indietro" in-app e' comunque
     * coperto dal loro backdrop e non cliccabile in questi stati, quindi
     * ignoriamo il back fisico invece di offrire una scorciatoia che il tap
     * non permetterebbe.
     */
    if (
      this.showWrongModal ||
      this.showTimeModal ||
      this.showCoinsModal ||
      this.showRewardModal ||
      this.arcadeTransitionVisible ||
      this.showArcadeChestRewardModal ||
      this.helpAnimation
    ) {
      return;
    }

    this.goBack();
  }

  private async handleAppBackgrounded() {
    if (this.adInProgress) return;
    if (this.lifeLostForLeaving) return;
    if (this.navigatingAway) return;
    if (this.loading || !this.currentQuestion) return;

    const isInsideActiveQuestion =
      !this.answered ||
      this.showTimeModal ||
      this.showExitModal ||
      this.showWrongModal;

    if (!isInsideActiveQuestion) return;

    this.lifeLostForLeaving = true;
    this.navigatingAway = true;

    this.stopTimer();

    if (this.dailyChallengeMode) {
      /*
       * Uscire dalla sfida giornaliera non costa mai una vita (vedi
       * confirmExitQuiz e il testo della modale di uscita): andare in
       * background per una notifica/telefonata/blocco schermo non va
       * trattato come un abbandono punito.
       */
      this.goToExitPage();
      return;
    }

    if (this.arcadeMode) {
      const user = await firstValueFrom(this.auth.user$);

      await this.quizScalataService.registraErroreScalata(user);
      await this.livesService.spendLife();
      this.goToExitPage();
      return;
    }

    await this.livesService.spendLife();
    this.goToExitPage();
  }

  setupLabels() {
    const categories: Record<string, { title: string; icon: string }> = {
      sport: { title: 'Sport', icon: '⚽' },
      cinema: { title: 'Cinema', icon: '🎬' },
      storia: { title: 'Storia', icon: '🏛️' },
      geografia: { title: 'Geografia', icon: '🌍' },
      scienza: { title: 'Scienze', icon: '🔬' },
      musica: { title: 'Musica', icon: '🎵' },
      tecnologia: { title: 'Tecnologia', icon: '💡' },
      altro: { title: 'Altro', icon: '⭐' },
    };

    this.categoryTitle = categories[this.categoryId]?.title || 'Quiz';
    this.categoryIcon = categories[this.categoryId]?.icon || '❓';
    this.difficultyTitle = this.getDifficultyTitle(this.difficultyId);
    this.difficultyIcon = this.getDifficultyIcon(this.difficultyId);
  }

  setupDailyChallengeLabels() {
    this.categoryId = 'daily';
    this.categoryTitle = 'Sfida Daily';
    this.categoryIcon = '';
    this.difficultyTitle = 'Random';
    this.difficultyIcon = '🎲';
    this.levelNumber = 1;
    this.displayLevelNumber = 1;
    this.totalLevels = DAILY_EVENTS_CONFIG.dailyChallengeQuestionCount;
  }

  private async setupArcadeLabels() {
    this.categoryId = 'arcade';
    this.categoryTitle = 'Scalata';
    this.categoryIcon = '⚡';
    this.difficultyId = 'easy';
    this.difficultyTitle = 'Progressiva';
    this.difficultyIcon = '📈';
    this.levelNumber = 1;
    this.displayLevelNumber = 1;
    this.totalLevels = await this.questionsService.getArcadeTotalLevels();
  }

  private getDifficultyTitle(difficultyId: DifficultyId): string {
    const difficulties: Record<DifficultyId, string> = {
      easy: 'Easy',
      medium: 'Medium',
      hard: 'Hard',
      extreme: 'Extreme',
    };

    return difficulties[difficultyId] || 'Easy';
  }

  private getDifficultyIcon(difficultyId: DifficultyId): string {
    const icons: Record<DifficultyId, string> = {
      easy: '⭐',
      medium: '🏅',
      hard: '🔥',
      extreme: '👑',
    };

    return icons[difficultyId] || '⭐';
  }

  get currentQuestion(): QuestionModel | null {
    return this.questions[this.currentIndex] || null;
  }

  get progressPercent(): number {
    if (!this.questions.length) return 0;

    if (this.arcadeMode) {
      const stepInBonus =
        ((this.displayLevelNumber - 1) % ARCADE_CONFIG.bonusEveryLevels) + 1;

      return (stepInBonus / ARCADE_CONFIG.bonusEveryLevels) * 100;
    }

    return ((this.currentIndex + 1) / this.questions.length) * 100;
  }

  get questionProgressLabel(): string {
    if (this.arcadeMode) {
      return `Livello Scalata ${this.displayLevelNumber}/${this.totalLevels}`;
    }

    if (this.dailyChallengeMode) {
      return `Domanda ${this.currentIndex + 1}/${this.questions.length}`;
    }

    return `Domanda ${this.displayLevelNumber}/${this.totalLevels}`;
  }

  get correctRewardLabel(): string {
    if (this.arcadeMode) {
      return `+${ARCADE_CONFIG.baseXpPerLevel} XP +${ARCADE_CONFIG.baseCoinsPerLevel}`;
    }

    return `+${this.xpPerQuestion} XP`;
  }

  get arcadeChestRewardLabel(): string {
    return `+${this.arcadeChestRewardCoins} TurtleCoins • +${this.arcadeChestRewardXp} XP`;
  }

  get timerPercent(): number {
    return this.quizAiutiTimerService.calcolaPercentualeTimer(
      this.timeLeft,
      this.maxTime,
    );
  }

  get answerLetters() {
    return ['A', 'B', 'C', 'D'];
  }

  selectAnswer(index: number) {
    if (
      this.answered ||
      this.hiddenAnswers.includes(index) ||
      this.showExitModal ||
      this.showTimeModal
    ) {
      return;
    }

    const question = this.currentQuestion;
    if (!question) return;

    this.selectedAnswerIndex = index;
    this.answered = true;
    this.isCorrect = index === question.correctIndex;

    this.stopTimer();

    if (this.isCorrect) {
      this.correctAnswers++;
      this.haptics.success();
      this.audioService.playCorrectQuiz();

      if (this.dailyChallengeMode) {
        void this.dailyEventsService.trackDailyChallengeCorrect();
      }

      /*
       * Non ripulito e senza controllo su navigatingAway, un'uscita
       * dal quiz (back fisico/in-app) entro questa finestra di 700ms
       * lasciava comunque eseguire nextQuestion()/finishQuiz() su
       * un'istanza gia' abbandonata: la vita veniva persa per l'uscita
       * E il livello risultava comunque completato/premiato subito dopo.
       * Bug reale trovato in un audit il 2026-09-14.
       */
      this.nextQuestionTimer = setTimeout(() => {
        this.nextQuestionTimer = undefined;
        if (this.navigatingAway) return;
        this.nextQuestion();
      }, 700);

      return;
    }

    this.wrongAnswers++;
    this.haptics.error();
    this.audioService.playErrorQuiz();

    this.wrongModalTimer = setTimeout(() => {
      this.wrongModalTimer = undefined;
      if (this.navigatingAway) return;
      this.showWrongModal = true;
    }, 450);
  }

  getAnswerClass(index: number): string {
    const question = this.currentQuestion;

    if (!this.answered || !question) return '';

    if (index === question.correctIndex) return 'correct';

    if (index === this.selectedAnswerIndex && !this.isCorrect) {
      return 'wrong';
    }

    return '';
  }

  async useHelp(helpId: HelpId) {
    this.haptics.light();

    const risultato = await this.quizAiutiTimerService.usaAiuto({
      idAiuto: helpId,
      aiutiDisponibili: this.helps,
      aiutiUsati: this.usedHelps,
      domandaCorrente: this.currentQuestion,
      haRisposto: this.answered,
      mostraModaleTempo: this.showTimeModal,
      mostraModaleUscita: this.showExitModal,
      animazioneAiutoAttiva: !!this.helpAnimation,
      modalitaSfidaGiornaliera: this.dailyChallengeMode,
      modalitaScalata: this.arcadeMode,
      idCategoria: this.categoryId,
      idDifficolta: this.difficultyId,
      numeroLivello: this.levelNumber,
      numeroLivelloScalata: this.displayLevelNumber,
      eseguiAnimazione: () => this.playHelpAnimation(helpId),
    });

    if (risultato.esito === 'monete_insufficienti') {
      this.neededCoins = risultato.costoRichiesto ?? 0;
      this.stopTimer();
      this.showCoinsModal = true;
      return;
    }

    if (risultato.esito !== 'ok') {
      /*
       * Se il cambio domanda non trova una domanda alternativa,
       * riprendiamo timer e audio della domanda originale.
       */
      if (helpId === 'switch') {
        this.resumeTimer();
      }

      return;
    }

    this.usedHelps.push(helpId);

    /*
     * Ogni aiuto conserva la logica esistente, ma applica il risultato
     * con una breve animazione dedicata e senza alterare timer o ricompense.
     */
    if (risultato.risposteDaNascondere) {
      await this.applicaEffettoCinquantaECinquanta(
        risultato.risposteDaNascondere,
      );
    }

    if (risultato.percentualiPubblico) {
      await this.applicaEffettoPubblico(risultato.percentualiPubblico);
    }

    if (risultato.nuovaDomanda) {
      await this.applicaNuovaDomanda(risultato.nuovaDomanda);
    }
  }

  async nextQuestion() {
    this.haptics.light();
    if (this.currentIndex >= this.questions.length - 1) {
      await this.finishQuiz();
      return;
    }

    this.currentIndex++;
    this.startCurrentQuestion();
  }

  async finishQuiz() {
    if (this.dailyChallengeMode) {
      await this.finishDailyChallenge();
      return;
    }

    if (this.arcadeMode) {
      await this.finishArcadeLevel();
      return;
    }

    try {
      const user = await firstValueFrom(this.auth.user$);
      const risultato =
        await this.quizCompletamentoService.completaQuizNormale({
          user,
          categoryId: this.categoryId,
          difficultyId: this.difficultyId,
          levelNumber: this.levelNumber,
          displayLevelNumber: this.displayLevelNumber,
          correctAnswers: this.correctAnswers,
          totalQuestions: this.questions.length,
          levelAlreadyCompleted: this.levelAlreadyCompleted,
          difficultyLevelNumbers: this.difficultyLevelNumbers,
        });

      this.levelAlreadyCompleted = risultato.levelAlreadyCompleted;

      if (risultato.completatoConPremio) {
        this.rewardXp = risultato.rewardXp;
        this.rewardDoubled = false;
        this.rewardDoubleLoading = false;
        this.rewardMessage = risultato.rewardMessage;
        this.rewardUnlockedMessage = risultato.rewardUnlockedMessage;
        this.showRewardModal = true;
        return;
      }

      this.navigatingAway = true;
      this.goToExitPage();
    } catch (error) {
      console.error('Errore salvataggio risultato quiz:', error);
      await this.mostraErroreSalvataggioRisultato(() => this.finishQuiz());
    }
  }

  markCurrentQuestionAsWrong() {
    if (this.answered) return;

    this.answered = true;
    this.isCorrect = false;
    this.wrongAnswers++;
    this.haptics.light();
    this.stopTimer();
  }

  resetQuestionState() {
    this.selectedAnswerIndex = null;
    this.answered = false;
    this.isCorrect = false;
    this.hiddenAnswers = [];
    this.showWrongModal = false;
    this.showTimeModal = false;
    this.showExitModal = false;
    this.showAudienceHint = false;
    this.audienceReveal = false;
    this.fiftyAnimatingAnswers = [];
    this.helpResultAnimating = false;
    this.questionTransition = 'idle';
    this.questionEntryActive = false;
    this.answersEntryActive = false;
    this.lifeLostForLeaving = false;
    this.timeLeft = this.maxTime;
  }

  async loseLifeAndContinue() {
    if (this.arcadeMode) {
      await this.loseArcadeLifeAndExit();
      return;
    }

    await this.livesService.spendLife();
    this.showWrongModal = false;
    this.nextQuestion();
  }

  // Video "continua"/"+5s" disponibile: limite per livello e limite giornaliero.
  get canWatchContinueAd(): boolean {
    return (
      this.continueAdsUsedInLevel < ADS_CONFIG.limits.continuePerLevel &&
      this.adLimits.canWatch('continue')
    );
  }

  async watchAdAndContinue() {
    if (this.adInProgress || !this.canWatchContinueAd) return;

    this.adInProgress = true;

    try {
      const reward =
        await this.quizVideoRewardService.guardaVideoReward('continue');

      if (!reward) return;

      this.continueAdsUsedInLevel++;
      this.showWrongModal = false;

      if (this.dailyChallengeMode) {
        this.retryCurrentDailyChallengeQuestion();
        return;
      }

      if (this.arcadeMode) {
        await this.switchQuestion();
        return;
      }

      await this.loadQuestions();
    } finally {
      this.adInProgress = false;
    }
  }

  async watchAdForMoreTime() {
    if (this.adInProgress || !this.canWatchContinueAd) return;

    this.adInProgress = true;

    try {
      const reward =
        await this.quizVideoRewardService.guardaVideoReward('continue');

      if (!reward) return;

      this.continueAdsUsedInLevel++;
      this.showTimeModal = false;
      this.answered = false;
      this.isCorrect = false;
      this.selectedAnswerIndex = null;
      this.timeLeft = 5;
      this.startTimer();
    } finally {
      this.adInProgress = false;
    }
  }

  async loseLifeAfterTimeExpired() {
    if (this.dailyChallengeMode) {
      await this.restartDailyChallenge();
      return;
    }

    if (this.arcadeMode) {
      await this.loseArcadeLifeAndExit();
      return;
    }

    await this.livesService.spendLife();

    this.markCurrentQuestionAsWrong();
    this.showTimeModal = false;
    this.nextQuestion();
  }

  async watchAdForCoins() {
    if (this.adInProgress || !this.adLimits.canWatch('coins')) return;

    this.adInProgress = true;

    try {
      const reward =
        await this.quizVideoRewardService.guardaVideoPerMonete(10);

      if (!reward) return;

      this.showCoinsModal = false;
      if (!this.answered && this.currentQuestion && this.timeLeft > 0) {
        this.startTimer();
      }
    } finally {
      this.adInProgress = false;
    }
  }

  closeCoinsModal() {
    this.showCoinsModal = false;

    if (!this.answered && this.currentQuestion && this.timeLeft > 0) {
      this.startTimer();
    }
  }

  /**
   * Chiude la modale premio e torna alla schermata dei livelli.
   * È il comportamento già esistente del bottone "Continua".
   */
  continueAfterReward() {
    this.haptics.heavy();
    this.showRewardModal = false;
    this.navigatingAway = true;

    this.goToExitPage();
  }

  /**
   * Nuovo flusso per i quiz normali: dalla modale premio porta subito
   * al livello successivo della stessa categoria/difficoltà, senza passare dai livelli.
   *
   * Fix importante: Ionic/Angular può riutilizzare la stessa QuizPage quando cambia
   * solo il parametro della rotta. Per questo non ci limitiamo a navigare, ma
   * aggiorniamo anche lo stato interno della pagina e ricarichiamo subito domande/progressi.
   */
  async vaiAllaDomandaSuccessivaDiretta() {
    const prossimoLivello = this.numeroLivelloSuccessivoDiretto;

    if (!this.mostraPulsanteLivelloSuccessivo || !prossimoLivello) {
      return;
    }

    this.haptics.heavy();
    this.stopTimer();

    this.showRewardModal = false;
    this.showWrongModal = false;
    this.showTimeModal = false;
    this.showExitModal = false;
    this.navigatingAway = false;

    // Il livello successivo è una nuova partita:
    // gli aiuti e il video "continua" devono tornare disponibili.
    this.usedHelps = [];
    this.continueAdsUsedInLevel = 0;
    this.helpAnimation = null;

    // Pulizia preventiva degli effetti prodotti dagli aiuti.
    this.hiddenAnswers = [];
    this.fiftyAnimatingAnswers = [];
    this.showAudienceHint = false;
    this.audienceReveal = false;
    this.helpResultAnimating = false;
    this.questionTransition = 'idle';
    this.audiencePercentages = [15, 20, 50, 15];

    this.levelNumber = prossimoLivello;

    void this.router.navigateByUrl(
      `/quiz/${this.categoryId}/${this.difficultyId}/${prossimoLivello}`,
      { replaceUrl: true },
    );

    await this.setupLevelProgress();
    await this.loadQuestions();
  }

  async watchAdAndDoubleReward() {
    if (this.dailyChallengeMode) {
      await this.watchAdAndDoubleDailyChallengeReward();
      return;
    }

    if (this.rewardDoubleLoading || this.rewardDoubled || this.rewardXp <= 0) {
      return;
    }

    this.rewardDoubleLoading = true;
    this.adInProgress = true;

    try {
      const user = await firstValueFrom(this.auth.user$);
      if (!user) return;

      const bonusXp = await this.quizVideoRewardService.raddoppiaXpQuizNormale(
        user.uid,
        this.categoryId,
        this.difficultyId,
        this.levelNumber,
        this.rewardXp,
      );

      if (bonusXp <= 0) return;

      this.rewardXp += bonusXp;
      this.rewardDoubled = true;
    } finally {
      this.adInProgress = false;
      this.rewardDoubleLoading = false;
    }
  }

  goBack() {
    if (this.loading || !this.currentQuestion) {
      this.navigatingAway = true;
      this.goToExitPage();
      return;
    }

    this.showExitModal = true;
  }

  closeExitModal() {
    this.showExitModal = false;

    if (this.timeLeft <= 0) {
      this.showTimeModal = true;
    }
  }

  async confirmExitQuiz() {
    this.showExitModal = false;
    this.stopTimer();
    this.navigatingAway = true;

    if (this.dailyChallengeMode) {
      this.goToExitPage();
      return;
    }

    if (this.arcadeMode) {
      await this.loseArcadeLifeAndExit();
      return;
    }

    await this.livesService.spendLife();
    this.goToExitPage();
  }

  returnToEvents() {
    this.haptics.light();
    this.stopTimer();
    this.showWrongModal = false;
    this.showTimeModal = false;
    this.showExitModal = false;
    this.navigatingAway = true;
    void this.navigation.navigateByUrl('/events/challenge');
  }

  private async loseArcadeLifeAndExit() {
    const user = await firstValueFrom(this.auth.user$);

    await this.quizScalataService.registraErroreScalata(user);
    await this.livesService.spendLife();

    this.markCurrentQuestionAsWrong();
    this.showWrongModal = false;
    this.showTimeModal = false;
    this.navigatingAway = true;
    this.goToExitPage();
  }

  private startCurrentQuestion() {
    this.resetQuestionState();

    if (
      this.dailyChallengeMode &&
      !this.trackedDailyQuestionIndexes.has(this.currentIndex)
    ) {
      this.trackedDailyQuestionIndexes.add(this.currentIndex);
      void this.dailyEventsService.trackDailyChallengeQuestion();
    }

    this.playQuestionEntrance();
    this.startTimer();
  }

  /*
   * Fa entrare con eleganza la card della nuova domanda e, subito dopo,
   * le risposte in rapida sequenza. Il cambio domanda conserva invece
   * la propria transizione cinematografica dedicata.
   */
  private playQuestionEntrance() {
    if (this.questionEntranceTimer) {
      clearTimeout(this.questionEntranceTimer);
    }

    this.questionEntryActive = false;
    this.answersEntryActive = false;

    this.questionEntranceTimer = setTimeout(() => {
      if (this.currentQuestion && this.questionTransition === 'idle') {
        this.questionEntryActive = true;
        this.answersEntryActive = true;
      }

      this.questionEntranceTimer = undefined;
    }, 20);
  }

  startTimer() {
    this.stopTimer(false);
    this.audioService.playCountdownQuiz();

    this.quizAiutiTimerService.avviaTimer({
      tempoIniziale: this.timeLeft,
      onTick: ({ tempoRimasto }) => {
        this.timeLeft = tempoRimasto;
      },
      onScaduto: () => {
        this.audioService.stopGameSound();
        this.audioService.playFinishTime();
        this.timeLeft = 0;
        this.showExitModal = false;
        this.showTimeModal = true;
      },
    });
  }

  stopTimer(stopGameSound = true) {
    this.quizAiutiTimerService.fermaTimer();

    if (stopGameSound) {
      this.audioService.stopGameSound();
    }
  }

  private async finishArcadeLevel() {
    const user = await firstValueFrom(this.auth.user$);
    let risultato: RisultatoCompletamentoScalata | null;

    try {
      risultato = await this.quizScalataService.completaLivelloScalata(
        user,
        this.displayLevelNumber,
      );
    } catch (error) {
      console.error('Errore salvataggio livello Scalata:', error);
      await this.mostraErroreSalvataggioRisultato(() =>
        this.finishArcadeLevel(),
      );
      return;
    }

    if (!risultato) {
      this.navigatingAway = true;
      this.goToExitPage();
      return;
    }

    this.arcadeRewardCoins = risultato.premio.baseCoins;
    this.arcadeRewardXp = risultato.premio.baseXp;
    this.arcadeChestRewardCoins = risultato.premio.bonusCoins;
    this.arcadeChestRewardXp = risultato.premio.bonusXp;
    this.arcadeRewardHasBonus = risultato.premio.hasBonus;

    await this.playArcadeTransition(
      this.displayLevelNumber,
      risultato.livelloSuccessivo,
      !risultato.premio.hasBonus,
    );

    if (risultato.premio.hasBonus) {
      this.arcadeChestCinematicPhase = 'opening';
      this.showArcadeChestRewardModal = true;

      void this.playArcadeChestCinematic();
    }
  }

  async continueAfterArcadeTransition() {
    this.haptics.light();
    this.loading = true;
    this.arcadeTransitionVisible = false;
    this.arcadeTransitionReady = false;
    this.usedHelps = [];
    this.continueAdsUsedInLevel = 0;
    await this.loadQuestions();
  }

  returnToArcadeMapAfterTransition() {
    this.haptics.light();
    this.arcadeTransitionVisible = false;
    this.arcadeTransitionReady = false;
    this.navigatingAway = true;
    this.goToExitPage();
  }

  continueAfterArcadeChestReward() {
    this.haptics.heavy();
    this.showArcadeChestRewardModal = false;
    this.arcadeChestCinematicPhase = 'opening';
    this.navigatingAway = true;
    this.goToExitPage();
  }

  private async playArcadeChestCinematic(): Promise<void> {
    this.arcadeChestCinematicPhase = 'opening';

    await this.wait(1600);

    if (!this.showArcadeChestRewardModal) return;

    this.arcadeChestCinematicPhase = 'flash';

    await this.wait(650);

    if (!this.showArcadeChestRewardModal) return;

    this.arcadeChestCinematicPhase = 'reward';
  }

  private async playArcadeTransition(
    fromLevel: number,
    toLevel: number,
    waitForUserChoice: boolean,
  ) {
    this.arcadeTransitionFrom = fromLevel;
    this.arcadeTransitionTo = toLevel;
    this.arcadeTransitionReady = false;
    this.arcadeTransitionVisible = true;

    await this.wait(this.arcadeRewardHasBonus ? 1900 : 1350);

    if (waitForUserChoice) {
      this.arcadeTransitionReady = true;
      return;
    }

    this.arcadeTransitionVisible = false;
  }

  private async finishDailyChallenge() {
    let result: { rewardCoins: number; alreadyClaimed: boolean };

    try {
      result = await this.dailyEventsService.completeDailyChallenge(
        this.correctAnswers,
        this.questions.length,
        this.usedHelps.length,
      );
    } catch (error) {
      console.error('Errore salvataggio sfida giornaliera:', error);
      await this.mostraErroreSalvataggioRisultato(() =>
        this.finishDailyChallenge(),
      );
      return;
    }

    this.dailyChallengeRewardCoins = result.rewardCoins;
    this.dailyChallengeRewardAlreadyClaimed = result.alreadyClaimed;
    this.rewardDoubled = false;
    this.rewardDoubleLoading = false;
    this.rewardMessage = result.alreadyClaimed
      ? 'Sfida giornaliera completata. Il premio di oggi era già stato riscosso.'
      : `Hai completato la sfida e ottenuto ${result.rewardCoins} TurtleCoins.`;
    this.rewardUnlockedMessage =
      this.correctAnswers === this.questions.length
        ? 'Percorso perfetto'
        : `${this.correctAnswers}/${this.questions.length} risposte corrette`;
    this.showRewardModal = true;
  }

  async restartDailyChallenge() {
    if (!this.dailyChallengeMode) return;

    this.stopTimer();
    this.showWrongModal = false;
    this.showTimeModal = false;
    this.showExitModal = false;
    this.usedHelps = [];
    this.continueAdsUsedInLevel = 0;
    this.selectedAnswerIndex = null;
    this.hiddenAnswers = [];
    this.showAudienceHint = false;
    await this.loadQuestions();
  }

  private retryCurrentDailyChallengeQuestion() {
    this.resetQuestionState();
    this.startTimer();
  }

  private async watchAdAndDoubleDailyChallengeReward() {
    if (
      this.rewardDoubleLoading ||
      this.rewardDoubled ||
      this.dailyChallengeRewardCoins <= 0
    ) {
      return;
    }

    this.rewardDoubleLoading = true;
    this.adInProgress = true;

    try {
      const bonusCoins =
        await this.quizVideoRewardService.raddoppiaPremioSfidaGiornaliera();

      if (bonusCoins <= 0) return;

      this.dailyChallengeRewardCoins += bonusCoins;
      this.rewardDoubled = true;
      this.rewardMessage = `Premio raddoppiato: ${this.dailyChallengeRewardCoins} TurtleCoins.`;
    } finally {
      this.adInProgress = false;
      this.rewardDoubleLoading = false;
    }
  }

  private goToExitPage() {
    if (this.dailyChallengeMode) {
      void this.navigation.navigateByUrl('/events/challenge');
      return;
    }

    if (this.arcadeMode) {
      void this.navigation.navigateByUrl('/arcade');
      return;
    }

    void this.navigation.navigateByUrl(
      `/levels/${this.categoryId}/${this.difficultyId}`,
    );
  }

  /*
   * Mostrata quando il salvataggio del risultato (quiz/arcade/sfida
   * giornaliera) fallisce per un errore di rete: prima l'errore veniva
   * inghiottito in silenzio (quiz normale, premio perso senza avviso) o
   * lasciava la pagina bloccata sull'ultima domanda senza alcun feedback
   * (arcade/sfida giornaliera, nessun try/catch). Il retry e' sempre sicuro:
   * un rifiuto di runTransaction() di Firestore significa che la scrittura
   * non e' mai stata committata (nessun queueing offline per le
   * transazioni), quindi non puo' causare un doppio accredito.
   */
  private async mostraErroreSalvataggioRisultato(
    retry: () => void,
  ): Promise<void> {
    if (this.destroyed) return;

    const alert = await this.alertController.create({
      header: 'Errore di connessione',
      message:
        'Non è stato possibile salvare il risultato. Controlla la connessione e riprova.',
      backdropDismiss: false,
      cssClass: 'quiz-alert',
      buttons: [
        {
          text: 'Riprova',
          handler: () => retry(),
        },
        {
          text: 'Esci',
          role: 'cancel',
          handler: () => {
            this.navigatingAway = true;
            this.goToExitPage();
          },
        },
      ],
    });

    await alert.present();
  }

  private async switchQuestion() {
    if (this.switchingQuestion) return;

    this.switchingQuestion = true;

    try {
      const nuovaDomanda =
        await this.quizAiutiTimerService.recuperaNuovaDomanda({
          modalitaSfidaGiornaliera: this.dailyChallengeMode,
          modalitaScalata: this.arcadeMode,
          idCategoria: this.categoryId,
          idDifficolta: this.difficultyId,
          numeroLivello: this.levelNumber,
          numeroLivelloScalata: this.displayLevelNumber,
        });

      if (!nuovaDomanda) return;

      await this.applicaNuovaDomanda(nuovaDomanda);
    } finally {
      this.switchingQuestion = false;
    }
  }

  // Applica una nuova domanda alla modalità corrente e riavvia lo stato della domanda.
  private async applicaNuovaDomanda(nuovaDomanda: QuestionModel) {
    this.helpResultAnimating = true;
    this.questionTransition = 'leaving';

    // La vecchia domanda esce prima di sostituire realmente i dati.
    await this.wait(280);

    if (this.dailyChallengeMode) {
      this.questions[this.currentIndex] = nuovaDomanda;
    } else {
      this.questions = [nuovaDomanda];
      this.currentIndex = 0;
    }

    /*
     * Puliamo lo stato senza avviare subito il timer: la nuova domanda
     * entra prima in scena e solo quando è visibile ripartono countdown e audio.
     */
    this.resetQuestionState();
    this.helpResultAnimating = true;
    this.questionTransition = 'entering';

    await this.wait(420);

    this.questionTransition = 'idle';
    this.helpResultAnimating = false;
    this.startTimer();
  }

  // Fa tremare e dissolvere le due risposte eliminate prima di nasconderle.
  private async applicaEffettoCinquantaECinquanta(
    risposteDaNascondere: number[],
  ) {
    this.helpResultAnimating = true;
    this.fiftyAnimatingAnswers = [...risposteDaNascondere];

    await this.wait(620);

    this.hiddenAnswers = [...risposteDaNascondere];
    this.fiftyAnimatingAnswers = [];
    this.helpResultAnimating = false;
    this.haptics.light();
    this.resumeTimer();
  }

  // Mostra il responso del pubblico facendo crescere progressivamente le barre.
  private async applicaEffettoPubblico(percentuali: number[]) {
    this.helpResultAnimating = true;
    this.audiencePercentages = [...percentuali];
    this.audienceReveal = false;
    this.showAudienceHint = true;

    // Un frame di attesa permette al browser di renderizzare le barre a zero.
    await this.wait(40);
    this.audienceReveal = true;

    await this.wait(760);

    this.helpResultAnimating = false;
    this.haptics.light();
    this.resumeTimer();
  }

  private pauseTimer() {
    this.stopTimer();
  }

  private resumeTimer() {
    if (!this.answered && !this.showTimeModal && this.currentQuestion) {
      this.startTimer();
    }
  }

  private async playHelpAnimation(helpId: HelpId) {
    this.pauseTimer();
    this.helpAnimation = helpId;
    await this.wait(1600);
    this.helpAnimation = null;
    /*
     * Timer e audio restano sospesi anche durante l'effetto finale:
     * 50:50 e pubblico li riprendono dopo aver mostrato il risultato,
     * mentre il cambio domanda li riavvia quando la nuova domanda è visibile.
     */
  }

  ngOnDestroy() {
    this.destroyed = true;

    if (this.questionEntranceTimer) {
      clearTimeout(this.questionEntranceTimer);
    }

    if (this.nextQuestionTimer) {
      clearTimeout(this.nextQuestionTimer);
    }

    if (this.wrongModalTimer) {
      clearTimeout(this.wrongModalTimer);
    }

    this.stopTimer();
    this.appStateListener?.remove();
    this.backButtonSub?.unsubscribe();
  }
}
