// Katalog kliček (skill moves) – sdílený obchodem, nastavením týmu a (přes window) enginem.
export type SkillDir = 'up' | 'down' | 'left' | 'right';
export interface SkillDef { id: string; name: string; stars: number; desc: string }
export const SKILL_DIRS: SkillDir[] = ['up', 'left', 'down', 'right'];
export const SKILL_CATALOG: SkillDef[] = [
  { id: 'open_up_fake_shot', name: 'Open Up Fake Shot', stars: 1, desc: 'Naznačená střela a odjezd do strany' },
  { id: 'knock_on', name: 'Knock On', stars: 1, desc: 'Míč předkopnutý před sebe do sprintu' },
  { id: 'fake_shot', name: 'Fake Shot', stars: 2, desc: 'Falešná střela, obránce sedne' },
  { id: 'stepover_and_exit', name: 'Stepover & Exit', stars: 2, desc: 'Přešlap a rychlý únik do strany' },
  { id: 'body_feint', name: 'Body Feint', stars: 2, desc: 'Náznak do jedné strany a odjezd na druhou' },
  { id: 'ball_roll_cut', name: 'Ball Roll Cut', stars: 2, desc: 'Odtažení míče podrážkou a únik do strany' },
  { id: 'roulette', name: 'Roulette', stars: 3, desc: 'Točená otočka kolem míče' },
  { id: 'heel_chop', name: 'Heel Chop', stars: 3, desc: 'Zasekávačka patou do strany' },
  { id: 'lateral_heel_to_heel', name: 'Lateral Heel to Heel', stars: 3, desc: 'Boční přenos míče patami' },
  { id: 'ball_roll', name: 'Ball Roll', stars: 3, desc: 'Přetažení míče podrážkou z nohy na nohu' },
  { id: 'reverse_stepover', name: 'Reverse Stepover', stars: 3, desc: 'Přešlap opačnou nohou a výpad do strany' },
  { id: 'rainbow', name: 'Rainbow', stars: 4, desc: 'Přehození míče přes hlavu obránce' },
  { id: 'drag_back_spin', name: 'Drag Back Spin', stars: 4, desc: 'Stažení míče a otočka' },
  { id: 'lane_change', name: 'Lane Change', stars: 4, desc: 'Rychlý přenos míče do jiného pruhu' },
  { id: 'scoop_turn', name: 'Scoop Turn', stars: 4, desc: 'Nabrání míče a otočka' },
  { id: 'heel_to_heel_flick', name: 'Heel to Heel Flick', stars: 4, desc: 'Přehození míče patami dopředu' },
  { id: 'hocus_pocus', name: 'Hocus Pocus', stars: 4, desc: 'Míč krouží kolem nohy tam a zpět' },
  { id: 'fake_pass_exit', name: 'Fake Pass Exit', stars: 4, desc: 'Falešná přihrávka a rychlý odjezd' },
  { id: 'advanced_rainbow', name: 'Advanced Rainbow', stars: 5, desc: 'Rainbow s tricky' },
  { id: 'reverse_elastico', name: 'Reverse Elastico', stars: 5, desc: 'Elastico opačným směrem' },
  { id: 'elastico', name: 'Elastico', stars: 5, desc: 'Klasické elastico (flip flap)' },
  { id: 'sombrero_flick', name: 'Sombrero Flick', stars: 5, desc: 'Vyhození míče přes soupeře' },
  { id: 'triple_elastico', name: 'Triple Elastico', stars: 5, desc: 'Trojité elastico za sebou' },
  { id: 'rabona_fake', name: 'Rabona Fake', stars: 5, desc: 'Naznačená rabona a změna směru' },
  { id: 'flair_rainbow', name: 'Flair Rainbow', stars: 5, desc: 'Nejvyšší show přehození' },
];
export const skillById = (id?: string | null) => SKILL_CATALOG.find(s => s.id === id);
export const skillMovePrice = (stars: number) => 300 * stars * stars;
export const FREE_SKILLS = SKILL_CATALOG.filter(s => s.stars === 1).map(s => s.id);
export function ownedSkillIds(pd: any): string[] { return Array.from(new Set([...FREE_SKILLS, ...((pd && pd.ownedSkills) || [])])); }
export const DIR_LABEL: Record<SkillDir, string> = { up: 'NAHORU', left: 'DOLEVA', down: 'DOLŮ', right: 'DOPRAVA' };
