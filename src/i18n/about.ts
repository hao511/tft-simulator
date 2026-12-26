import type { Loc } from '../data/types.ts';

/** Longer texts of the about dialog. */
export const HOW_TO: Loc[] = [
  {
    en: 'Pick champions from the list or drag them onto the board. The lower half is yours, the upper half is the opponent’s.',
    zh: '從清單點選英雄，或直接拖到棋盤上。下半部是我方，上半部是敵方。',
  },
  {
    en: 'Select a champion to change its star level, items, health, mana, stacks and anything else its kit asks about.',
    zh: '點選棋盤上的英雄，可以調整星級、裝備、生命、魔力、層數，以及該英雄專屬的設定。',
  },
  {
    en: 'Boards at the top has the strong comps of the patch and the ones you saved, ready to go onto either side.',
    zh: '上方的「盤面」裡有本版本的強勢陣容，也能存下自己的常用組合，一鍵匯入任一方。',
  },
  {
    en: 'Traits, augments, level, player health and gold are set per side in the left column. Open a trait or augment with a gear to answer its questions.',
    zh: '左側可分別設定雙方的羈絆、強化符文、等級、玩家血量與金幣。有齒輪圖示的羈絆與符文可以展開細部設定。',
  },
  {
    en: 'Press Fight to watch one round. You can pause, scrub, step frame by frame, and continue editing from any moment.',
    zh: '按下「開打」觀看一回合戰鬥，可以暫停、拖曳時間軸、逐步播放，也能從任一時刻接著編輯。',
  },
  {
    en: 'Simulate many fights to get a win rate, then click any square to watch that exact fight.',
    zh: '模擬多場可以得到勝率，點選任一格就能觀看那一場戰鬥。',
  },
  {
    en: 'Find positions tries more than two hundred ways to line up either side and lists the ones that win more often. One click puts one of them on the board, and Undo takes it back.',
    zh: '「自動找站位」會替任一方試兩百多種擺法，列出勝率更高的幾種；按「套用」就會換上，也可以復原。',
  },
];

export const SHORTCUTS: { keys: string[]; text: Loc }[] = [
  { keys: ['1', '2', '3', '4'], text: { en: 'Star level of the selected champion', zh: '設定所選英雄的星級' } },
  { keys: ['←', '↑', '→', '↓'], text: { en: 'Move the focused champion', zh: '移動焦點中的英雄' } },
  { keys: ['Delete'], text: { en: 'Remove the selected champion', zh: '移除所選英雄' } },
  { keys: ['Ctrl', 'Z'], text: { en: 'Undo (with Shift: redo)', zh: '復原（加 Shift 為重做）' } },
  { keys: ['Space'], text: { en: 'Play or pause the replay', zh: '播放或暫停回放' } },
  { keys: ['←', '→'], text: { en: 'Jump one second in the replay', zh: '回放跳轉一秒' } },
  { keys: [',', '.'], text: { en: 'Step through the replay', zh: '回放逐步前進或後退' } },
];

export const ACCURACY: Loc[] = [
  {
    en: 'Numbers, traits, items and augments come from the live game data and follow every patch. Combat rules follow Riot’s patch notes and were checked against real fights in a broadcast.',
    zh: '數值、羈絆、裝備與符文皆取自正式服資料，並隨版本更新；戰鬥規則依照 Riot 的更新公告，並用實況中的真實對局核對過。',
  },
  {
    en: 'The game does not publish cast times or how it breaks ties between targets. The cast times of most champions were measured in broadcasts, the rest are estimates. The simulator is good at comparing versions of one board, such as other positions or items. A difference below about 25 points may not hold in the game.',
    zh: '官方沒有公開施放時間與同距離目標的選擇方式。多數英雄的施放時間已從實況中實測，其餘部分為估計值。模擬器適合比較同一個盤面的不同版本，例如換站位或換裝備；勝率差距在 25 個百分點以內時，實戰不一定如此。',
  },
  {
    en: 'It is weaker at telling which of two different comps is stronger. Compared with real matches it was right in 60% of the cases, where a coin would get 50%.',
    zh: '拿來判斷兩套不同陣容誰比較強則較不可靠：和真實對戰統計相比，只有 60% 判斷正確（隨便猜是 50%）。',
  },
];

export const CREDITS: { name: string; url: string; text: Loc }[] = [
  {
    name: 'MetaTFT',
    url: 'https://www.metatft.com/',
    text: { en: 'champion, trait, item and augment data', zh: '英雄、羈絆、裝備與符文資料' },
  },
  {
    name: 'DAK.GG',
    url: 'https://dak.gg/tft',
    text: { en: 'cross-check for mid-patch changes', zh: '比對版本中的數值更新' },
  },
  {
    name: 'tactics.tools',
    url: 'https://tactics.tools/team-compositions',
    text: { en: 'match statistics behind the strong comps', zh: '強勢陣容的對戰統計' },
  },
  {
    name: 'Riot Data Dragon',
    url: 'https://developer.riotgames.com/docs/lol#data-dragon',
    text: { en: 'official names and artwork', zh: '官方名稱與圖片' },
  },
  {
    name: 'CommunityDragon',
    url: 'https://www.communitydragon.org/',
    text: { en: 'attack timings and projectile speeds', zh: '普攻時機與飛行速度' },
  },
  {
    name: 'TFTraits',
    url: 'https://tftraits.com/',
    text: { en: 'lengths of casts that were not measured, in rounded form', zh: '未實測的施放時間（取概略值）' },
  },
];

/** Notice required by Riot's policy for fan projects. */
export const DISCLAIMER: Loc = {
  en: 'TFT Combat Simulator is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.',
  zh: '本專案並非 Riot Games 官方產品，亦未獲其認可，內容不代表 Riot Games 或任何參與製作、管理其產品人員的立場。Riot Games 及其相關產品皆為 Riot Games, Inc. 的商標或註冊商標。',
};

export const REPOSITORY = 'https://github.com/hao511/tft-simulator';
