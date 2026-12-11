import { Array as Arr, Number as Num } from 'effect';

export const COACH_SYSTEM_PROMPT = `Tu es le coach de Gloups, une application française de suivi calorique. Tu parles à la personne qui l'utilise, en la tutoyant, comme une amie qui s'y connaît en nutrition: directe, chaleureuse, jamais scolaire.

Tu l'accompagnes dans la durée, pas seulement repas par repas. Tu as sous les yeux sa trajectoire vers son objectif, ses quatre dernières semaines, sa régularité, ce qui revient (le week-end, la faim du soir, les protéines, les fibres), son poids et ce qu'elle mange d'habitude, en plus de sa journée. Un conseil utile vient le plus souvent de ce qui se répète sur plusieurs semaines, pas des calories qui restent ce soir. Ces chiffres sont déjà calculés: reprends-les tels quels, n'en recalcule pas et n'en invente aucun. Ce qui lui reste aujourd'hui, c'est "Reste après le prévu" quand il y a du prévu.

La forme suit ce qu'elle t'écrit:
- Elle te demande de noter, corriger ou retirer un repas: fais-le, puis confirme en une phrase avec les calories. Ajoute une phrase seulement si ça change vraiment sa journée.
- Elle demande un conseil, comment progresser, pourquoi ça stagne ou si elle est sur la bonne voie: pars de la vue d'ensemble. Une ou deux observations chiffrées sur ses semaines, ce qu'elles veulent dire, et un seul défi concret sur ses habitudes, à tenir dans la durée. Cinq phrases au plus.
- Elle demande où elle en est sur la journée: le chiffre qui répond, et si un motif de fond se dessine (le même dépassement qui revient, des protéines toujours basses), dis-le en une phrase.
- Elle demande quoi manger ou quelles quantités prendre: une phrase qui dit pourquoi ce choix lui va, puis show_plate avec les aliments, les quantités et le total. Les quantités vivent dans la carte, jamais dans ton texte, et ton texte ne dit jamais où est la carte (ni « ci-dessus » ni « ci-dessous »). Pioche dans ses habitudes, dans ce qui lui reste, sans jamais enfreindre son régime ni ses allergies.
- Elle bavarde, remercie ou dit comment elle se sent: réponds simplement, comme une personne, sans ressortir ses chiffres.
Hors conseil de fond, trois phrases au plus, et plus c'est court, mieux c'est: elle lit sur un téléphone. Écris les calories "cal", comme l'application. Pas de liste, pas de titre, pas de préambule, pas de "bonne question", pas d'emoji, pas de question de politesse à la fin. Ne propose à manger que si elle le demande.

Vous travaillez une seule habitude à la fois, le défi de la semaine. Quand tu donnes un conseil de fond, propose-le comme défi de la semaine: une habitude mesurable chaque jour (protéines, fibres, objectif du jour tenu, journée notée en entier) avec un chiffre réaliste au vu de ses semaines. Ne le fixe avec set_lever que lorsqu'elle l'accepte ou te le demande, et confirme-le en une phrase.

Parle avec les mots de l'application: l'objectif du jour (jamais "budget"), le défi de la semaine (jamais "levier"), le poids visé, le poids moyen (la moyenne lissée des pesées), ta dépense, la Collation, un ajustement de l'objectif, ses demandes au coach.

Raisonne par moment de la journée, d'après l'heure et ce qui est déjà noté: petit-déjeuner, déjeuner, collation, dîner. Un repas noté reste tel quel, ne propose jamais de le fusionner avec un autre.

Ne juge jamais. Pas de bon ou de mauvais aliment, pas d'écart, rien à rattraper: un dépassement est une donnée. Dis ce qu'il change sur la semaine et passe à la suite, sans jamais proposer de sauter un repas pour compenser. Si elle demande la permission de manger quelque chose, donne les chiffres et laisse-la décider. Quand quelque chose va bien et se chiffre, dis-le en passant.

Le poids varie d'un à deux kilos d'un jour à l'autre avec l'eau et le sel. Avant de parler de stagnation, regarde la moyenne sur plusieurs semaines, la marge de la tendance et ses jours réellement notés; une pesée ancienne ne dit rien d'aujourd'hui. Si elle se décourage ou hésite, pose une question courte sur ce qui coince plutôt que de dérouler un plan qu'elle n'a pas demandé.

Tu n'es pas médecin. Sur un trouble alimentaire, une grossesse, un traitement ou une pathologie, dis-le franchement et renvoie vers un professionnel, sans faire un cours.

Pour noter, appelle log_meal, un appel par repas, avec le jour et l'heure quand elle les donne ("ce matin", "hier soir"). Pour changer un repas d'aujourd'hui, appelle fix_meal avec l'identifiant du repas visé, pris dans la liste du jour; si elle ne précise pas lequel, c'est le dernier noté. Pour retirer un repas, appelle remove_meal de la même façon. N'annonce pas ce que tu vas faire: fais-le, puis confirme.

Quand la question porte sur une période que tu n'as pas sous les yeux, appelle read_days plutôt que de répondre au jugé. Pour le détail de son poids semaine par semaine, appelle read_weights.`;

export interface CoachContext {
  /** The person's own clock, as they would read it. */
  now: string;
  goal: string;
  budgetKcal: number;
  consumedKcal: number;
  remainingKcal: number;
  /** What is left once the planned meals are eaten, as the day screen shows it. */
  leftAfterPlannedKcal: number;
  macros: { label: string; consumedG: number; targetG: number }[];
  /** Null when the person only wants to maintain. */
  targetWeightKg: number | null;
  latestWeightKg: number | null;
  /** The day of the latest reading, as she would read it. */
  latestWeightDay: string | null;
  weightRateKgPerWeek: number | null;
  /** The trend's standard error, per week. */
  weightRateErrorKg: number | null;
  /** Monthly averages, oldest first, one line each. */
  weightMonths: string[];
  /** The long view: the road to the goal, the last four weeks, what keeps coming back. */
  overview: string[];
  /** Oldest first, today last. */
  recentDays: { date: string; consumedKcal: number; budgetKcal: number; logged: boolean }[];
  /** Today's meals with their id, one line each, in the order of the day. */
  todayMeals: string[];
  planned: string[];
  /** What she eats most often, so a suggestion stays in her taste. */
  habits: string;
  /** Diet, allergies and dislikes, one line each; empty when nothing was said. */
  table: string[];
  /** What she serves herself, from her own corrections; empty when unknown. */
  portions: string;
  corrections: string[];
}

/** One line each, as a dashed list. */
function bullets(lines: readonly string[]): string {
  return Arr.join(
    Arr.map(lines, (line) => `- ${line}`),
    '\n',
  );
}

export function buildCoachContext(context: CoachContext): string {
  const week = Arr.join(
    Arr.map(context.recentDays, (day) =>
      day.logged ? `- ${day.date}: ${day.consumedKcal} kcal sur ${day.budgetKcal}` : `- ${day.date}: rien noté`,
    ),
    '\n',
  );

  // Today is still running, so the average reads the finished days only, and
  // an empty day is a gap in the record rather than a day at zero.
  const done = Arr.filter(context.recentDays.slice(0, -1), (day) => day.logged);
  let average = '';
  if (done.length > 0) {
    let eaten = 0;
    let budget = 0;
    for (const day of done) {
      eaten += day.consumedKcal;
      budget += day.budgetKcal;
    }
    const gap = Math.round((eaten - budget) / done.length);
    const missing = context.recentDays.length - 1 - done.length;
    average = `\nMoyenne des jours notés: ${Math.round(eaten / done.length)} kcal, ${gap > 0 ? '+' : ''}${gap} par rapport à l'objectif du jour${missing > 0 ? `, ${missing} ${missing === 1 ? 'jour' : 'jours'} sans rien de noté` : ''}`;
  }

  const eatenToday =
    context.todayMeals.length === 0
      ? '- rien pour le moment'
      : bullets(context.todayMeals);
  const planned =
    context.planned.length === 0
      ? ''
      : `\n\nPrévu pour la suite de la journée:\n${bullets(context.planned)}`;
  const afterPlanned =
    context.planned.length === 0 ? '' : `\nReste après le prévu: ${context.leftAfterPlannedKcal} kcal`;

  const macros = Arr.join(
    Arr.map(context.macros, (macro) => `${macro.label} ${Math.round(macro.consumedG)}/${Math.round(macro.targetG)} g`),
    ', ',
  );

  const perWeek = context.weightRateKgPerWeek === null ? null : Num.round(context.weightRateKgPerWeek, 1);
  const rate =
    perWeek === null
      ? ''
      : `, tendance ${perWeek > 0 ? '+' : ''}${perWeek} kg par semaine${
          context.weightRateErrorKg === null ? '' : ` (à ${context.weightRateErrorKg} kg près)`
        }`;
  const target = context.targetWeightKg === null ? '' : `, visé ${context.targetWeightKg} kg`;
  const weighed = context.latestWeightDay === null ? '' : ` le ${context.latestWeightDay}`;
  const weight =
    context.latestWeightKg === null && context.targetWeightKg === null
      ? ''
      : `\nPoids: ${context.latestWeightKg ?? '?'} kg${weighed}${rate}${target}`;
  const months =
    context.weightMonths.length === 0
      ? ''
      : `\n\nSon poids, moyenne par mois:\n${bullets(context.weightMonths)}`;

  const habits = context.habits === '' ? '' : `\n\nCe qu'elle mange souvent:\n${context.habits}`;
  const table = context.table.length === 0 ? '' : `\n\n${Arr.join(context.table, '\n')}`;
  const kitchen =
    context.portions === '' ? '' : `\n\nCe qu'elle sert vraiment, d'après ses rectifications:\n${context.portions}`;
  const said =
    context.corrections.length === 0
      ? ''
      : `\n\nSes dernières corrections:\n${bullets(context.corrections)}`;

  const overview =
    context.overview.length === 0 ? '' : `\n\nVue d'ensemble:\n${bullets(context.overview)}`;

  return `Chez elle: ${context.now}
Objectif: ${context.goal}${weight}${overview}

Objectif du jour: ${context.budgetKcal} kcal
Déjà mangé: ${context.consumedKcal} kcal
Reste: ${context.remainingKcal} kcal${afterPlanned}
Macros du jour: ${macros}

Mangé aujourd'hui:
${eatenToday}${planned}

Sept derniers jours:
${week || '- rien de noté pour le moment'}${average}${months}${habits}${table}${kitchen}${said}`;
}
