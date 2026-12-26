/**
 * THE PAGES' SHAPES AT COMPUTER WIDTH, AS NUMBERS (prototype, loading
 * placeholder survey).
 *
 * Measured on the loaded pages at 1920, 1440, 1280, 1180, 1100, 1024, 900 and
 * 768 px wide, 800 high. One entry per page; a page is a few REGIONS, each one
 * element, and a region's BARS are one picture in its background
 * (./shape-view.tsx draws them). Nothing here is a word except what is known
 * without asking: New chat, New message, Opening….
 *
 * A region:
 *   box     its CSS box. `--po-rail` is the sidebar (244px from 1024, 64px
 *           from 768 to 1023), `--po-list` the list beside a thread or a
 *           conversation (380px from 1180, else 36% of the card, 260 to 300).
 *   when    the windows it is drawn in (WHEN below); every width without one.
 *   in      the region it stands inside; its box is then inside that one.
 *   radius, ground, line (a hairline), lift (a card's shadow).
 *   bars    in px from the region's own top left.
 *
 * A bar: x from the left, or r from the right, or c from the middle; y from
 * the top, or b from the bottom; w in px or a share of the region's width
 * ('62%'); h; rad (half its height when left out); t its tone: 1 bar, .7
 * soft, .35 faint (an outlined pill), 'line' the hairline colour.
 */

export type Bar = { x?: number | string; r?: number; c?: number; y?: number; b?: number; w: number | string; h: number; rad?: number; t?: number | 'line' };
export type Bars = Bar | { times: number; dy: number; of: Bar[] };
export type Region = {
  id: string; in?: string; when?: keyof typeof WHEN;
  box: string; radius?: string; ground?: 'panel' | 'card' | 'sky' | 'pic' | 'sun' | 'soft'; line?: boolean; lift?: boolean;
  bars?: Bars[]; text?: 'newChat' | 'newMessage' | 'title' | 'opening';
};

/** The windows a region is drawn in. The same names are app.css's `.po-w-*`. */
export const WHEN = {
  phone: '(max-width: 767.98px)',
  desk: '(min-width: 768px)',
  /** The list beside the thread: from 784 (64px sidebar + 20 + 700). */
  beside: '(min-width: 784px)',
  /** The thread over the list. */
  over: '(min-width: 768px) and (max-width: 783.98px)',
  large: '(min-width: 1024px)',
  medium: '(min-width: 768px) and (max-width: 1023.98px)',
  /** New chat's four starts on one row. */
  /** "How it got here" beside the thread. */
  steps: '(min-width: 1536px)',
  /** Messages' list beside a conversation and its reply thread. */
  roomy: '(min-width: 1600px)',
  startsRow: '(min-width: 1240px)',
  startsTwo: '(min-width: 784px) and (max-width: 1239.98px)',
  /** The Hub's picture beside its words: its column is 786px or more. */
  heroBeside: '(min-width: 906px) and (max-width: 1023.98px), (min-width: 1086px)',
  heroOver: '(min-width: 768px) and (max-width: 905.98px), (min-width: 1024px) and (max-width: 1085.98px)',
  wide: '(min-width: 1280px)',
  notWide: '(min-width: 768px) and (max-width: 1279.98px)',
} as const;

const PAGE_LEFT = 'calc(var(--po-rail) + 8px)';
/** The Workshop's and Messages' one card, 8px after the sidebar, 12px from the window's end and foot. */
const CARD = `left:${PAGE_LEFT};right:12px;top:56px;bottom:12px`;

/** The Workshop's list: 380 wide at 1280. Its rows are 46px; one with its project's name is 64. */
const LIST: Region[] = [
  { id: 'list', box: `left:${PAGE_LEFT};top:56px;bottom:12px;width:var(--po-list)`, when: 'beside', radius: '20px 0 0 20px', ground: 'panel', line: true, bars: [
    { x: 13, y: 15, w: 36, h: 36, rad: 10 }, { x: 59, y: 18, w: 90, h: 13 }, { x: 59, y: 37, w: '34%', h: 10, t: 0.7 }, { r: 17, y: 28, w: 92, h: 10, t: 0.7 },
    { x: 0, y: 162, w: '100%', h: 1, t: 'line' },
    { x: 15, y: 178, w: 14, h: 12, rad: 4, t: 0.7 }, { x: 35, y: 178, w: 74, h: 11 },
    { times: 10, dy: 46, of: [{ x: 19, y: 215, w: 16, h: 16, rad: 4 }, { x: 47, y: 208, w: '62%', h: 12 }, { x: 47, y: 228, w: 62, h: 9, t: 0.7 }, { r: 17, y: 218, w: 31, h: 10, t: 0.7 }] },
  ] },
  { id: 'list-new', in: 'list', box: 'left:13px;right:13px;top:61px;height:40px', when: 'beside', radius: '12px', ground: 'sun', text: 'newChat' },
  { id: 'list-search', in: 'list', box: 'left:13px;right:113px;top:111px;height:36px', when: 'beside', radius: '10px', ground: 'card', line: true, bars: [{ x: 12, y: 11, w: 14, h: 14 }, { x: 36, y: 13, w: '55%', h: 10, t: 0.7 }] },
  { id: 'list-filter', in: 'list', box: 'right:13px;width:97px;top:114px;height:30px', when: 'beside', radius: '8px', ground: 'soft' },
  { id: 'list-tray', in: 'list', box: 'left:1px;right:1px;bottom:1px;height:48px', when: 'beside', radius: '18px 18px 0 0', ground: 'card', line: true, bars: [{ x: 14, y: 17, w: 16, h: 14 }, { x: 34, y: 18, w: 71, h: 11 }, { x: 144, y: 18, w: 97, h: 11 }, { r: 17, y: 18, w: 14, h: 11, t: 0.7 }] },
];

/** Five steps on one line, 6px between: 16px in from its card at both ends. */
const STEPS: Bars[] = [0, 1, 2, 3, 4].flatMap((i): Bar[] => [
  { x: `${i * 20.2}%`, y: 0, w: '19.2%', h: 5 }, { x: `${i * 20.2}%`, y: 12, w: 27, h: 9, t: 0.7 },
]);

const headOf = (steps: boolean, lines: 1 | 2): number => (steps ? 119 : 83) + (lines === 2 ? 25 : 0);
/**
 * The thread's own column. Under 784px, where it stands over the list, its
 * head starts with the way back to the list and the rest is 48px on (`lead`).
 * Its head is 144px with two lines of title and the
 * steps, 119 with one line; 25 less again without the steps (a decision). A
 * request has the steps only once a change is built for it.
 * From 1536px "How it got here" stands at its right (332px, 20px
 * between) and the column is 899px at most: `--po-thread-end`.
 */
const threadIn = (parent: string, steps: boolean, named: boolean, lines: 1 | 2 = 2, lead = 0, got = true): Region[] => [
  { id: 'head', in: parent, box: `left:12px;right:${got ? 'var(--po-thread-end)' : '13px'};top:13px;height:${headOf(steps, lines)}px${got ? ';max-width:899px' : ''}`, radius: '12px 12px 0 0', ground: 'card', line: true, bars: [
    ...(lead ? [{ x: 16, y: 20, w: 34, h: 34, t: 0.35 } as Bar] : []),
    { x: lead + 16, y: 14, w: 44, h: 44, rad: 12 }, { x: lead + 72, y: 22, w: 64, h: 10, t: 0.7 }, { x: lead + 148, y: 22, w: 94, h: 10, t: 0.7 }, { x: lead + 251, y: 16, w: 110, h: 24, t: 0.35 },
    { r: 77, y: 20, w: 34, h: 34, t: 0.35 }, { r: 25, y: 29, w: 16, h: 16, rad: 4, t: 0.7 },
    ...(named ? [] : [{ x: lead + 72, y: 47, w: '58%', h: 17, rad: 5 }, ...(lines === 2 ? [{ x: lead + 72, y: 72, w: '30%', h: 17, rad: 5 }] : [])]),
  ] },
  ...(named ? [{ id: 'title', in: 'head', box: 'left:72px;right:128px;top:43px', text: 'title' } as Region] : []),
  ...(steps ? [{ id: 'steps', in: 'head', box: 'left:16px;right:16px;top:106px;height:24px', bars: STEPS } as Region] : []),
  { id: 'body', in: parent, box: `left:12px;right:${got ? 'var(--po-thread-end)' : '13px'};top:${headOf(steps, lines) + 12}px;bottom:0${got ? ';max-width:899px' : ''}`, ground: 'card', line: true, bars: [
    { x: 16, y: 28, w: '94%', h: 12 }, { x: 16, y: 52, w: '41%', h: 12 },
    { x: 16, y: 256, w: 132, h: 13 }, { x: 16, y: 278, w: '80%', h: 10, t: 0.7 }, { x: 16, y: 338, w: 170, h: 10, t: 0.7 }, { x: 16, y: 362, w: 72, h: 40, t: 0.35 },
  ] },
  { id: 'block', in: 'body', box: 'left:16px;right:16px;top:94px;height:132px', radius: '16px', ground: 'soft' },
  ...(steps ? [{ id: 'steps-2', in: 'body', box: 'left:16px;right:16px;top:300px;height:24px', bars: STEPS } as Region] : []),
  ...(got ? [{ id: 'got', in: parent, when: 'steps', box: 'left:min(calc(100% - 345px), 931px);width:332px;top:13px;height:211px', radius: '12px', ground: 'card', line: true, bars: [{ x: 16, y: 17, w: 109, h: 12 }, { x: 16, y: 46, w: 30, h: 30, rad: 8 }, { x: 58, y: 48, w: 60, h: 12 }, { x: 58, y: 68, w: 100, h: 10, t: 0.7 }] } as Region] : []),
  { id: 'reply', in: parent, box: `left:12px;right:${got ? 'var(--po-thread-end)' : '13px'};bottom:13px;height:80px`, radius: '12px', ground: 'card', line: true, lift: true },
  { id: 'reply-box', in: 'reply', box: 'left:16px;right:16px;top:12px;height:56px', radius: '22px', ground: 'card', line: true, bars: [{ x: 16, y: 20, w: 16, h: 16, t: 0.7 }, { x: 48, y: 22, w: 56, h: 11, t: 0.7 }, { r: 4, y: 12, w: 36, h: 36, t: 0.35 }] },
];
/** What a thread's column draws while the thread is read (thread-host.tsx); the row that was pressed gives the title. */
export const threadColumn = (steps: boolean, named: boolean): Region[] => [
  { id: 'side', box: 'inset:0', ground: 'card' }, ...threadIn('side', steps, named),
];

const SIDE: Region[] = [
  { id: 'side', box: `left:calc(var(--po-rail) + 8px + var(--po-list));right:12px;top:56px;bottom:12px`, when: 'beside', radius: '0 20px 20px 0', ground: 'card', line: true },
  { id: 'side-over', box: CARD, when: 'over', radius: '20px', ground: 'card', line: true },
];
const roomy = (list: Region[]): Region[] => list.map((r) => ({ ...r, when: 'roomy' as const }));
const both = (of: (parent: string, lead: number) => Region[]): Region[] => [
  ...of('side', 0).map((r) => ({ ...r, when: r.when || ('beside' as const) })),
  ...of('side-over', 48).filter((r) => r.when !== 'steps').map((r) => ({ ...r, id: `${r.id}-o`, in: r.in === 'side-over' ? r.in : `${r.in}-o`, when: 'over' as const })),
];

/** New chat beside the list: centred on the card's middle, 14px under it. 252px high on one row of starts, 296 on two. */
const ASK: Region[] = [
  { id: 'ask', in: 'side', box: 'left:24px;right:25px;top:calc(50% + 14px - 126px);height:252px', when: 'startsRow', bars: [
    { c: 0, y: 0, w: 44, h: 44, rad: 12 }, { c: 0, y: 64, w: 420, h: 22, rad: 6 }, { c: -89, y: 110, w: 171, h: 30, t: 0.35 }, { c: 92, y: 110, w: 176, h: 30, t: 0.35 },
    { c: -212, y: 216, w: 124, h: 36, t: 0.35 }, { c: -75, y: 216, w: 135, h: 36, t: 0.35 }, { c: 72, y: 216, w: 143, h: 36, t: 0.35 }, { c: 213, y: 216, w: 123, h: 36, t: 0.35 },
  ] },
  { id: 'ask-2', in: 'side', box: 'left:24px;right:25px;top:calc(50% + 14px - 148px);height:296px', when: 'startsTwo', bars: [
    { c: 0, y: 0, w: 44, h: 44, rad: 12 }, { c: 0, y: 64, w: 420, h: 22, rad: 6 }, { c: -89, y: 110, w: 171, h: 30, t: 0.35 }, { c: 92, y: 110, w: 176, h: 30, t: 0.35 },
    { c: -143, y: 216, w: 124, h: 36, t: 0.35 }, { c: -6, y: 216, w: 135, h: 36, t: 0.35 }, { c: 141, y: 216, w: 143, h: 36, t: 0.35 }, { c: 0, y: 260, w: 123, h: 36, t: 0.35 },
  ] },
  { id: 'ask-box', in: 'ask', box: 'left:0;right:0;margin-inline:auto;max-width:720px;top:154px;height:48px', when: 'startsRow', radius: '24px', ground: 'card', line: true, bars: [{ x: 14, y: 15, w: 18, h: 18, t: 0.7 }, { x: 48, y: 19, w: 180, h: 10, t: 0.7 }, { r: 6, y: 6, w: 36, h: 36, t: 0.35 }] },
  { id: 'ask-2-box', in: 'ask-2', box: 'left:0;right:0;margin-inline:auto;max-width:720px;top:154px;height:48px', when: 'startsTwo', radius: '24px', ground: 'card', line: true, bars: [{ x: 14, y: 15, w: 18, h: 18, t: 0.7 }, { x: 48, y: 19, w: 180, h: 10, t: 0.7 }, { r: 6, y: 6, w: 36, h: 36, t: 0.35 }] },
];
/** Under 784px the Workshop is its list alone, as wide as the card. */
const LIST_OVER: Region[] = LIST.map((r) => ({ ...r, id: `${r.id}-o`, in: r.in && `${r.in}-o`, when: 'over' as const, box: r.id === 'list' ? CARD : r.box, radius: r.id === 'list' ? '20px' : r.radius }));

/** Messages' list. Rows are 60px. Under 784px it is alone, as wide as the card. */
const msgList = (over: boolean): Region[] => {
  const s = over ? '-o' : ''; const when = over ? 'over' as const : 'beside' as const;
  return [
    { id: `mlist${s}`, when, box: over ? CARD : `left:${PAGE_LEFT};top:56px;bottom:12px;width:calc(var(--po-list) + 1px)`, radius: over ? '20px' : '20px 0 0 20px', ground: 'panel', line: true, bars: [
      { x: 15, y: 19, w: 90, h: 14 }, { r: 15, y: 22, w: 39, h: 10, t: 0.7 }, { x: 17, y: 163, w: 76, h: 10 },
      { times: 9, dy: 60, of: [{ x: 17, y: 190, w: 44, h: 44 }, { x: 73, y: 196, w: '48%', h: 12 }, { x: 73, y: 218, w: '56%', h: 10, t: 0.7 }, { r: 17, y: 197, w: 29, h: 9, t: 0.7 }] },
    ] },
    { id: `mnew${s}`, in: `mlist${s}`, when, box: 'left:13px;right:13px;top:49px;height:40px', radius: '12px', ground: 'sun', text: 'newMessage' },
    { id: `msearch${s}`, in: `mlist${s}`, when, box: 'left:13px;right:13px;top:97px;height:36px', radius: '10px', ground: 'card', line: true, bars: [{ x: 12, y: 11, w: 14, h: 14 }, { x: 36, y: 13, w: 150, h: 10, t: 0.7 }] },
  ];
};
/** Two-line messages, from the box up: other people's and yours by turns, 74px for each pair of lines. */
const BUBBLES: Bars[] = [
  { times: 4, dy: -149, of: [
    { x: 17, b: 104, w: 32, h: 32 }, { x: 63, b: 123, w: 150, h: 11, t: 0.7 }, { x: 59, b: 76, w: '48%', h: 37, rad: 16, t: 0.7 },
    { r: 17, b: 151, w: '44%', h: 37, rad: 16, t: 0.7 }, { r: 21, b: 193, w: 48, h: 9, t: 0.35 },
  ] },
];
const talkIn = (parent: string, lead: number): Region[] => [
  { id: 'talk', in: parent, box: 'inset:0', bars: [
    ...(lead ? [{ x: 17, y: 15, w: 36, h: 36, t: 0.35 } as Bar] : []),
    { x: lead + 17, y: 13, w: 40, h: 40 }, { x: lead + 69, y: 17, w: 190, h: 13 }, { x: lead + 69, y: 38, w: 96, h: 10, t: 0.7 }, { r: 17, y: 17, w: 32, h: 32, t: 0.35 }, { r: 61, y: 17, w: 32, h: 32, t: 0.35 },
    ...BUBBLES,
  ] },
  { id: 'talk-box', in: parent, box: 'left:17px;right:17px;bottom:13px;height:44px', radius: '22px', ground: 'card', line: true, bars: [{ x: 13, y: 13, w: 18, h: 18, t: 0.7 }, { x: 48, y: 17, w: 150, h: 10, t: 0.7 }, { r: 4, y: 4, w: 36, h: 36, t: 0.35 }] },
];
/** A reply thread beside its conversation: 42% of the card, 420px at most. Messages' list is away until the window is 1600px. */
const REPLY: Region[] = [
  { id: 'side', box: 'left:calc(var(--po-rail) + 8px + var(--po-reply-list));right:12px;top:56px;bottom:12px', radius: '20px', ground: 'card', line: true },
  { id: 'chat', in: 'side', box: 'left:0;right:min(420px,42%);top:0;bottom:0', bars: [
    { x: 17, y: 13, w: 40, h: 40 }, { x: 69, y: 17, w: 220, h: 13 }, { x: 69, y: 38, w: 72, h: 10, t: 0.7 }, { r: 17, y: 17, w: 32, h: 32, t: 0.35 }, { r: 61, y: 17, w: 32, h: 32, t: 0.35 }, ...BUBBLES,
  ] },
  { id: 'chat-box', in: 'chat', box: 'left:17px;right:17px;bottom:13px;height:44px', radius: '22px', ground: 'card', line: true, bars: [{ x: 48, y: 17, w: 150, h: 10, t: 0.7 }, { r: 4, y: 4, w: 36, h: 36, t: 0.35 }] },
  { id: 'reply-col', in: 'side', box: 'right:0;width:min(420px,42%);top:0;bottom:0', line: true, bars: [
    { x: 16, y: 15, w: 55, h: 13 }, { x: 16, y: 37, w: '50%', h: 10, t: 0.7 }, { r: 17, y: 17, w: 32, h: 32, t: 0.35 },
    { x: 16, y: 78, w: 32, h: 32 }, { x: 62, y: 81, w: 150, h: 11, t: 0.7 }, { x: 58, y: 102, w: '72%', h: 58, rad: 16, t: 0.7 },
    { c: 0, y: 176, w: 50, h: 9, t: 0.7 },
    { x: 16, y: 200, w: 32, h: 32 }, { x: 62, y: 203, w: 150, h: 11, t: 0.7 }, { x: 58, y: 224, w: '72%', h: 58, rad: 16, t: 0.7 }, { x: 58, y: 290, w: '50%', h: 37, rad: 16, t: 0.7 },
  ] },
  { id: 'reply-col-box', in: 'reply-col', box: 'left:16px;right:17px;bottom:13px;height:44px', radius: '22px', ground: 'card', line: true, bars: [{ x: 48, y: 17, w: 100, h: 10, t: 0.7 }, { r: 4, y: 4, w: 36, h: 36, t: 0.35 }] },
];

/**
 * The Hub. Its column is 1132px at most, 28px from the sidebar and the
 * window's end, centred when there is more. The picture is 16:10; beside the
 * words it is 54% of the card less 45px. A name of one line makes the words
 * 44px shorter; the card's height is the picture's, so nothing under it moves.
 * Homeroom's own Hub has no picture: 312px, one line more of words (22px)
 * under 800px.
 */
const COL = 'left:0;right:0;margin-inline:auto';
const HUB_BELOW = (top: string): Region[] => [
  { id: 'counts', in: 'below', box: `left:0;width:340px;top:${top};height:82px`, radius: '20px', ground: 'card', line: true, bars: [{ x: 66, y: 14, w: 38, h: 10, t: 0.7 }, { x: 69, y: 38, w: 33, h: 22, rad: 6 }, { x: 235, y: 14, w: 40, h: 10, t: 0.7 }, { x: 196, y: 32, w: 36, h: 36, t: 0.35 }, { x: 240, y: 44, w: 75, h: 12 }, { x: 170, y: 0, w: 1, h: 82, t: 'line' }] },
  { id: 'foryou', in: 'below', box: 'left:0;width:340px;top:112px;height:150px', bars: [{ x: 6, y: 0, w: 57, h: 10, t: 0.7 }] },
  { id: 'door-1', in: 'foryou', box: 'left:0;right:0;top:20px;height:61px', radius: '20px', ground: 'card', line: true, bars: [{ x: 14, y: 15, w: 30, h: 30, rad: 8 }, { x: 56, y: 14, w: 76, h: 12 }, { x: 56, y: 35, w: '60%', h: 10, t: 0.7 }] },
  { id: 'door-2', in: 'foryou', box: 'left:0;right:0;top:89px;height:61px', radius: '20px', ground: 'card', line: true, bars: [{ x: 14, y: 15, w: 30, h: 30, rad: 8 }, { x: 56, y: 14, w: 76, h: 12 }, { x: 56, y: 35, w: '50%', h: 10, t: 0.7 }] },
  { id: 'talk-card', in: 'below', box: 'left:352px;right:0;top:0;height:400px', radius: '20px', ground: 'card', line: true, bars: [{ x: 16, y: 16, w: 88, h: 14 }, { x: 16, y: 37, w: 320, h: 9, t: 0.7 }, { r: 16, y: 14, w: 82, h: 34, t: 0.35 }, { x: 16, y: 149, w: 220, h: 10, t: 0.7 }] },
  { id: 'talk-post', in: 'talk-card', box: 'left:12px;right:12px;top:76px;height:46px', radius: '22px', ground: 'card', line: true, bars: [{ x: 6, y: 7, w: 32, h: 32 }, { x: 90, y: 18, w: 90, h: 10, t: 0.7 }] },
];
const HUB: Region[] = [
  { id: 'col', box: 'left:calc(var(--po-rail) + 28px);right:28px;top:81px;bottom:0;max-width:1132px;margin-inline:auto', bars: [] },
  { id: 'back', in: 'col', box: 'left:0;width:83px;top:0;height:36px', radius: '999px', ground: 'card', line: true, bars: [{ x: 12, y: 11, w: 12, h: 12, rad: 4 }, { x: 30, y: 12, w: 39, h: 11 }] },
  // With the picture beside the words.
  { id: 'hero', in: 'col', when: 'heroBeside', box: `${COL};top:46px;aspect-ratio:auto;height:calc((54cqw - 45px) * .625 + 36px)`, radius: '26px', ground: 'sky' },
  { id: 'pic', in: 'hero', when: 'heroBeside', box: 'left:18px;top:18px;bottom:18px;width:calc(54% - 45px)', radius: '18px', ground: 'pic' },
  { id: 'words', in: 'hero', when: 'heroBeside', box: 'left:calc(54% + 3px);right:30px;top:calc(50% - 130px);height:261px', bars: [
    { x: 0, y: 0, w: 146, h: 28 }, { x: 0, y: 65, w: 64, h: 64, rad: 16 }, { x: 78, y: 46, w: '58%', h: 30, rad: 7 }, { x: 78, y: 90, w: '42%', h: 30, rad: 7 }, { x: 78, y: 138, w: 200, h: 11, t: 0.7 },
    { x: 0, y: 167, w: 118, h: 30, t: 0.7 }, { x: 128, y: 175, w: 119, h: 12, t: 0.7 }, { x: 0, y: 209, w: '85%', h: 52 }, { r: 0, y: 209, w: 52, h: 52 },
  ] },
  { id: 'below', in: 'col', when: 'heroBeside', box: `${COL};top:calc((54cqw - 45px) * .625 + 92px);bottom:0` },
  ...HUB_BELOW('0').map((r) => ({ ...r, when: 'heroBeside' as const })),
  // With the picture over the words.
  { id: 'hero-o', in: 'col', when: 'heroOver', box: `${COL};top:46px;height:calc((100cqw - 36px) * .625 + 280px)`, radius: '26px', ground: 'sky' },
  { id: 'pic-o', in: 'hero-o', when: 'heroOver', box: 'left:18px;right:18px;top:18px;height:calc((100cqw - 36px) * .625)', radius: '18px', ground: 'pic' },
  { id: 'words-o', in: 'hero-o', when: 'heroOver', box: 'left:18px;right:30px;bottom:18px;height:216px', bars: [
    { x: 0, y: 6, w: 146, h: 28 }, { x: 0, y: 46, w: 64, h: 64, rad: 16 }, { x: 78, y: 50, w: 340, h: 28, rad: 7 }, { x: 78, y: 92, w: 200, h: 11, t: 0.7 },
    { x: 0, y: 122, w: 118, h: 30, t: 0.7 }, { x: 128, y: 130, w: 119, h: 12, t: 0.7 }, { x: 0, y: 164, w: '88%', h: 52 }, { r: 0, y: 164, w: 52, h: 52 },
  ] },
];
/** Homeroom's own Hub: words only. */
const HUB_BARE: Region[] = [
  HUB[0], HUB[1],
  { id: 'hero', in: 'col', box: `${COL};top:46px;height:312px`, radius: '26px', ground: 'sky', bars: [
    { x: 34, y: 30, w: 146, h: 28 }, { x: 34, y: 73, w: 64, h: 64, rad: 16 }, { x: 112, y: 76, w: 203, h: 32, rad: 7 }, { x: 112, y: 124, w: 206, h: 11, t: 0.7 }, { x: 34, y: 157, w: '63%', h: 13, t: 0.7 },
    { x: 34, y: 188, w: 140, h: 30, t: 0.7 }, { x: 184, y: 197, w: 124, h: 12, t: 0.7 }, { x: 34, y: 230, w: 400, h: 52 }, { x: 442, y: 230, w: 52, h: 52 },
  ] },
  { id: 'below', in: 'col', when: 'large', box: `${COL};top:368px;bottom:0` },
  ...HUB_BELOW('0').filter((r) => r.id !== 'counts').map((r) => ({ ...r, when: 'large' as const, box: r.id === 'foryou' ? 'left:0;width:340px;top:6px;height:150px' : r.box })),
  { id: 'below-o', in: 'col', when: 'medium', box: `${COL};top:368px;bottom:0` },
  { id: 'foryou-o', in: 'below-o', when: 'medium', box: 'left:0;right:0;top:6px;height:150px', bars: [{ x: 6, y: 0, w: 57, h: 10, t: 0.7 }] },
  { id: 'door-1-o', in: 'foryou-o', when: 'medium', box: 'left:0;right:0;top:20px;height:61px', radius: '20px', ground: 'card', line: true, bars: [{ x: 14, y: 15, w: 30, h: 30, rad: 8 }, { x: 56, y: 14, w: 76, h: 12 }, { x: 56, y: 35, w: 260, h: 10, t: 0.7 }] },
  { id: 'door-2-o', in: 'foryou-o', when: 'medium', box: 'left:0;right:0;top:89px;height:61px', radius: '20px', ground: 'card', line: true, bars: [{ x: 14, y: 15, w: 30, h: 30, rad: 8 }, { x: 56, y: 14, w: 76, h: 12 }, { x: 56, y: 35, w: 180, h: 10, t: 0.7 }] },
];

/** Settings. From 1024px its groups stand at the left and Profile beside them; its form's height is the same for everybody. */
const rows = (n: number, dy: number, sub: boolean): Bars[] => [{ times: n, dy, of: [{ x: 12, y: (dy - 30) / 2, w: 30, h: 30, rad: 8 }, { x: 54, y: sub ? 15 : dy / 2 - 6, w: 120, h: 12 }, ...(sub ? [{ x: 54, y: 37, w: 250, h: 9, t: 0.7 } as Bar] : []), { r: 9, y: dy / 2 - 6, w: 12, h: 12, rad: 4, t: 0.7 }] }];
const SETTINGS: Region[] = [
  { id: 'settings-head', when: 'large', box: 'left:calc(var(--po-rail) + 60px);width:360px;top:98px;height:90px', bars: [{ x: 0, y: 14, w: 157, h: 34, rad: 8 }, { x: 0, y: 68, w: 338, h: 13, t: 0.7 }] },
  { id: 'settings-nav', when: 'large', box: 'left:calc(var(--po-rail) + 36px);width:360px;top:216px;bottom:0', radius: '20px 20px 0 0', ground: 'card', line: true, bars: [{ x: 14, y: 104, w: 143, h: 17, rad: 5 }, { x: 14, y: 357, w: 151, h: 17, rad: 5 }, { x: 14, y: 473, w: 218, h: 17, rad: 5 }] },
  { id: 'settings-find', in: 'settings-nav', when: 'large', box: 'left:8px;right:8px;top:10px;height:40px', radius: '999px', ground: 'card', line: true, bars: [{ x: 14, y: 12, w: 16, h: 16 }, { x: 44, y: 15, w: 90, h: 10, t: 0.7 }] },
  { id: 'settings-1', in: 'settings-nav', when: 'large', box: 'left:8px;right:8px;top:130px;height:184px', radius: '16px', ground: 'card', line: true, bars: rows(4, 46, false) },
  { id: 'settings-2', in: 'settings-nav', when: 'large', box: 'left:8px;right:8px;top:384px;height:46px', radius: '16px', ground: 'card', line: true, bars: rows(1, 46, false) },
  { id: 'settings-3', in: 'settings-nav', when: 'large', box: 'left:8px;right:8px;top:499px;height:46px', radius: '16px', ground: 'card', line: true, bars: rows(1, 46, false) },
  { id: 'settings-page', when: 'large', box: 'left:calc(var(--po-rail) + 438px);right:32px;top:217px;height:449px', radius: '20px', ground: 'card', line: true, bars: [
    { x: 21, y: 24, w: 67, h: 20, rad: 6 }, { x: 21, y: 57, w: '74%', h: 11, t: 0.7 }, { x: 41, y: 184, w: 120, h: 120, rad: 14 }, { x: 205, y: 99, w: 82, h: 10, t: 0.7 }, { x: 205, y: 195, w: 62, h: 10, t: 0.7 }, { x: 205, y: 275, w: 30, h: 10, t: 0.7 },
  ] },
  { id: 'settings-form', in: 'settings-page', when: 'large', box: 'left:349px;right:21px;top:88px;height:340px', bars: [{ x: 0, y: 0, w: '100%', h: 40, rad: 10, t: 0.35 }, { x: 0, y: 96, w: '100%', h: 40, rad: 10, t: 0.35 }, { x: 0, y: 176, w: '100%', h: 66, rad: 10, t: 0.35 }, { x: 0, y: 284, w: 130, h: 56, t: 0.35 }] },
  { id: 'settings-m', when: 'medium', box: 'left:calc(var(--po-rail) + 52px);right:52px;top:64px;bottom:0', bars: [{ x: 0, y: 11, w: 115, h: 25, rad: 6 }, { x: 0, y: 51, w: 317, h: 11, t: 0.7 }, { x: 6, y: 144, w: 143, h: 15, rad: 5 }, { x: 6, y: 459, w: 151, h: 15, rad: 5 }] },
  { id: 'settings-m-find', in: 'settings-m', when: 'medium', box: 'left:0;right:0;top:85px;height:40px', radius: '999px', ground: 'card', line: true, bars: [{ x: 14, y: 12, w: 16, h: 16 }, { x: 44, y: 15, w: 90, h: 10, t: 0.7 }] },
  { id: 'settings-m-1', in: 'settings-m', when: 'medium', box: 'left:0;right:0;top:168px;height:272px', radius: '16px', ground: 'card', line: true, bars: rows(4, 68, true) },
  { id: 'settings-m-2', in: 'settings-m', when: 'medium', box: 'left:0;right:0;top:483px;height:56px', radius: '16px', ground: 'card', line: true, bars: rows(1, 56, false) },
];

/** Needs you: rows of 68px, 52px from the sidebar and the window's end. */
const NEEDS: Region[] = [
  { id: 'needs-head', box: 'left:calc(var(--po-rail) + 52px);width:200px;top:94px;height:12px', bars: [{ x: 0, y: 0, w: 160, h: 11, t: 0.7 }] },
  { id: 'needs-list', box: 'left:calc(var(--po-rail) + 52px);right:52px;top:116px;bottom:0', radius: '20px 20px 0 0', ground: 'card', line: true, bars: [{ times: 11, dy: 68, of: [{ x: 16, y: 21, w: 26, h: 26, rad: 8 }, { x: 58, y: 17, w: 360, h: 12 }, { x: 58, y: 40, w: 270, h: 10, t: 0.7 }, { r: 16, y: 28, w: 12, h: 12, rad: 4, t: 0.7 }, { x: 58, y: 68, w: '100%', h: 1, t: 'line' }] }] },
];
/** One project's Needs you: 520px and centred, and from 1280 628 to 720 with the words beside it (340px). */
const REVIEW_BARS: Bars[] = [{ x: 16, y: 16, w: 36, h: 36, t: 0.35 }, { x: 62, y: 24, w: 148, h: 11, t: 0.7 }, { x: 16, y: 72, w: '92%', h: 15, rad: 5 }, { x: 16, y: 95, w: '20%', h: 15, rad: 5 }];
const REVIEW_FOOT: Bars[] = [{ x: 0, y: 2, w: 44, h: 44, t: 0.35 }, { x: 52, y: 0, w: '38%', h: 48 }, { x: '49%', y: 0, w: '38%', h: 48, t: 0.35 }, { r: 15, y: 18, w: 34, h: 12, t: 0.7 }];
const REVIEW: Region[] = [
  { id: 'review-mid', when: 'wide', box: 'left:calc(var(--po-rail) + 28px);right:28px;top:81px;bottom:16px;max-width:1072px;margin-inline:auto' },
  { id: 'review', in: 'review-mid', when: 'wide', box: 'left:0;right:352px;top:0;bottom:0', radius: '16px', ground: 'card', line: true, bars: REVIEW_BARS },
  { id: 'review-pic', in: 'review', when: 'wide', box: 'left:16px;right:16px;top:130px;bottom:80px', radius: '16px', ground: 'soft' },
  { id: 'review-foot', in: 'review', when: 'wide', box: 'left:16px;right:16px;bottom:16px;height:48px', bars: REVIEW_FOOT },
  { id: 'review-words', in: 'review-mid', when: 'wide', box: 'right:0;width:340px;top:0;height:378px', radius: '16px', ground: 'card', line: true, bars: [{ x: 16, y: 20, w: '88%', h: 10 }, { x: 16, y: 40, w: '80%', h: 10 }, { x: 16, y: 60, w: '84%', h: 10 }, { x: 16, y: 80, w: '50%', h: 10 }, { x: 16, y: 162, w: '90%', h: 36, t: 0.35 }, { times: 3, dy: 48, of: [{ x: 16, y: 228, w: 30, h: 30, rad: 8 }, { x: 58, y: 237, w: 110, h: 12 }] }] },
  { id: 'review-n', when: 'notWide', box: 'left:var(--po-rail);right:0;top:81px;bottom:16px;width:520px;margin-inline:auto', radius: '16px', ground: 'card', line: true, bars: [...REVIEW_BARS, { x: 16, y: 132, w: '90%', h: 11, t: 0.7 }, { x: 16, y: 154, w: '80%', h: 11, t: 0.7 }] },
  { id: 'review-n-pic', in: 'review-n', when: 'notWide', box: 'left:16px;right:16px;top:188px;bottom:80px', radius: '16px', ground: 'soft' },
  { id: 'review-n-foot', in: 'review-n', when: 'notWide', box: 'left:16px;right:16px;bottom:16px;height:48px', bars: REVIEW_FOOT },
];

/** The same on a phone: a card 4px from the window's edges, its picture, and the row of answers. */
const REVIEW_PHONE: Region[] = [
  { id: 'review-p', when: 'phone', box: 'left:4px;right:4px;top:59px;bottom:calc(69px + env(safe-area-inset-bottom, 0px))', radius: '16px', ground: 'card', line: true, bars: [
    { x: 16, y: 28, w: 150, h: 11, t: 0.7 }, { r: 16, y: 16, w: 36, h: 36, t: 0.35 }, { x: 16, y: 73, w: '88%', h: 14, rad: 5 }, { x: 16, y: 96, w: '64%', h: 14, rad: 5 }, { x: 16, y: 135, w: '86%', h: 11, t: 0.7 }, { x: 16, y: 156, w: '78%', h: 11, t: 0.7 },
  ] },
  { id: 'review-p-pic', in: 'review-p', when: 'phone', box: 'left:16px;right:16px;top:188px;bottom:80px', radius: '16px', ground: 'soft' },
  { id: 'review-p-foot', in: 'review-p', when: 'phone', box: 'left:16px;right:16px;bottom:16px;height:48px', bars: [{ x: 0, y: 5, w: 38, h: 38, t: 0.35 }, { x: '14.5%', y: 0, w: '31.5%', h: 48 }, { x: '49%', y: 0, w: '31%', h: 48, t: 0.35 }, { r: 14, y: 18, w: 34, h: 12, t: 0.7 }] },
];
/** A reply thread on a phone: its head, "Thread" and where it is, is a card; the messages and the box are the second. */
const REPLY_PHONE: Region[] = [
  { id: 'reply-p-head', when: 'phone', box: 'left:16px;right:16px;top:61px;height:68px', radius: '20px', ground: 'card', line: true, bars: [{ x: 14, y: 17, w: 62, h: 15, rad: 5 }, { x: 14, y: 43, w: 172, h: 11, t: 0.7 }] },
  { id: 'reply-p', when: 'phone', box: 'left:16px;right:16px;top:139px;bottom:calc(68px + env(safe-area-inset-bottom, 0px))', radius: '20px', ground: 'card', line: true, bars: [
    { x: 15, y: 12, w: 32, h: 32 }, { x: 60, y: 16, w: 170, h: 11, t: 0.7 }, { x: 58, y: 37, w: 250, h: 82, rad: 16, t: 0.7 },
    { c: 0, y: 134, w: 50, h: 9, t: 0.7 },
    { x: 15, y: 158, w: 32, h: 32 }, { x: 60, y: 162, w: 170, h: 11, t: 0.7 }, { x: 58, y: 183, w: 250, h: 60, rad: 16, t: 0.7 }, { x: 62, y: 251, w: 246, h: 82, rad: 16, t: 0.7 },
  ] },
  { id: 'reply-p-box', in: 'reply-p', when: 'phone', box: 'left:12px;right:12px;bottom:12px;height:44px', radius: '22px', ground: 'card', line: true, bars: [{ x: 13, y: 13, w: 18, h: 18, t: 0.7 }, { x: 48, y: 17, w: 110, h: 10, t: 0.7 }, { r: 4, y: 4, w: 36, h: 36, t: 0.35 }] },
];
/** Your own page at 1280 and wider: a face of 192px beside the name, two columns under it. Narrower, its head and one column. */
const YOU: Region[] = [
  { id: 'you', when: 'wide', box: 'left:var(--po-rail);right:0;top:0;bottom:0;max-width:1036px;margin-inline:auto', bars: [
    { x: 60, y: 104, w: 192, h: 192 }, { x: 280, y: 119, w: 280, h: 32, rad: 7 }, { x: 280, y: 175, w: 330, h: 32, rad: 7 }, { x: 280, y: 226, w: 170, h: 13 }, { x: 280, y: 259, w: 384, h: 12, t: 0.7 }, { x: 280, y: 283, w: 418, h: 12, t: 0.7 }, { x: 280, y: 340, w: 330, h: 10, t: 0.7 },
    { x: 725, y: 120, w: 148, h: 44 }, { x: 900, y: 134, w: 86, h: 15, t: 0.7 }, { x: 734, y: 321, w: 30, h: 18, rad: 5 }, { x: 728, y: 349, w: 42, h: 10, t: 0.7 }, { x: 904, y: 321, w: 30, h: 18, rad: 5 }, { x: 888, y: 349, w: 64, h: 10, t: 0.7 },
    { x: 446, y: 401, w: 63, h: 14, t: 0.7 }, { x: 554, y: 401, w: 66, h: 14, t: 0.7 }, { x: 664, y: 401, w: 70, h: 14, t: 0.7 }, { x: 779, y: 401, w: 42, h: 14, t: 0.7 }, { x: 865, y: 401, w: 60, h: 14, t: 0.7 }, { x: 438, y: 436, w: 566, h: 1, t: 'line' },
    { x: 52, y: 541, w: 104, h: 16, rad: 5 },
  ] },
  { id: 'you-1', in: 'you', when: 'wide', box: 'left:36px;width:360px;top:387px;height:134px', radius: '20px', ground: 'card', line: true, bars: [{ x: 16, y: 18, w: 38, h: 38 }, { x: 66, y: 21, w: 130, h: 12 }, { x: 66, y: 44, w: 70, h: 10, t: 0.7 }, { x: 16, y: 84, w: 150, h: 12 }, { x: 16, y: 106, w: 230, h: 10, t: 0.7 }] },
  { id: 'you-2', in: 'you', when: 'wide', box: 'left:36px;width:360px;top:572px;height:216px', radius: '20px', ground: 'card', line: true, bars: [{ times: 3, dy: 72, of: [{ x: 16, y: 14, w: 44, h: 44, rad: 16 }, { x: 76, y: 20, w: 100, h: 12 }, { x: 76, y: 42, w: 170, h: 10, t: 0.7 }] }] },
  { id: 'you-3', in: 'you', when: 'wide', box: 'left:438px;right:32px;top:461px;height:421px', radius: '20px', ground: 'card', line: true, bars: [{ x: 20, y: 26, w: 120, h: 18, rad: 6 }, ...[0, 1, 2, 3].flatMap((i): Bar[] => [{ x: `${7.5 + i * 23.4}%`, y: 78, w: 28, h: 20, rad: 5 }, { x: `${5.5 + i * 23.4}%`, y: 112, w: 52, h: 10, t: 0.7 }]), { x: 20, y: 160, w: 100, h: 12 }, { x: 20, y: 240, w: '92%', h: 1, t: 'line' }, { x: 20, y: 298, w: 130, h: 12, t: 0.7 }] },
  { id: 'you-m', when: 'notWide', box: 'left:calc(var(--po-rail) + 24px);right:24px;top:40px;bottom:0', bars: [{ x: 28, y: 40, w: 176, h: 176 }, { x: 232, y: 52, w: 260, h: 32, rad: 7 }, { x: 232, y: 108, w: 300, h: 32, rad: 7 }, { x: 232, y: 160, w: 170, h: 13 }, { x: 232, y: 194, w: '50%', h: 12, t: 0.7 }, { x: 232, y: 218, w: '46%', h: 12, t: 0.7 }] },
];
/** Somebody else's page: one card, 672px at most, centred in the page. */
const PERSON: Region[] = [
  { id: 'person', when: 'desk', box: 'left:var(--po-rail);right:0;width:min(672px, calc(100% - var(--po-rail) - 32px));margin-inline:auto;top:68px;height:214px', radius: '20px', ground: 'card', line: true, bars: [{ x: 20, y: 100, w: 80, h: 80 }, { x: 116, y: 105, w: 240, h: 18, rad: 6 }, { x: 116, y: 133, w: 170, h: 11, t: 0.7 }, { r: 20, y: 100, w: 82, h: 34 }, { x: 116, y: 160, w: 91, h: 34, t: 0.35 }] },
  { id: 'person-band', in: 'person', when: 'desk', box: 'left:0;right:0;top:0;height:80px', radius: '20px 20px 0 0', ground: 'soft' },
];

const APP: Region[] = [{ id: 'app', box: CARD, radius: '20px', ground: 'card', line: true }, { id: 'opening', in: 'app', box: 'inset:0', text: 'opening' }];

/** The sidebar, only until the browser has read the real one (about 0.15s with the processor slowed 4 times). */
export const RAIL: Region = { id: 'rail', box: 'left:0;top:48px;bottom:0;width:var(--po-rail)', bars: [
  { times: 3, dy: 40, of: [{ x: 23, y: 32, w: 18, h: 18, rad: 5, t: 0.7 }] },
] };

export const SHAPES: Record<string, Region[]> = {
  change: [...LIST, ...SIDE, ...both((p, lead) => threadIn(p, true, false, 2, lead))],
  thread: [...LIST, ...SIDE, ...both((p, lead) => threadIn(p, false, false, 2, lead))],
  /** A group decision's name is short: one line. */
  decision: [...LIST, ...SIDE, ...both((p, lead) => threadIn(p, false, false, 1, lead, false))],
  workshop: [...LIST, ...LIST_OVER, SIDE[0], ...ASK],
  hub: HUB,
  'hub-bare': HUB_BARE,
  messages: [...msgList(false), ...msgList(true), { ...SIDE[0], id: 'side' }, { id: 'to', in: 'side', when: 'beside', box: 'left:16px;right:17px;top:0;bottom:0', bars: [{ c: 0, y: 232, w: 280, h: 18, rad: 6 }, { c: 0, y: 274, w: 460, h: 46, rad: 12, t: 0.35 }] }, { id: 'to-box', in: 'side', when: 'beside', box: 'left:17px;right:17px;bottom:13px;height:56px', radius: '22px', ground: 'card', line: true, bars: [{ x: 14, y: 22, w: 150, h: 11, t: 0.7 }, { r: 8, y: 10, w: 36, h: 36, t: 0.35 }] }],
  conversation: [...msgList(false), ...SIDE, ...both(talkIn)],
  reply: [...roomy(msgList(false)), ...REPLY],
  settings: SETTINGS,
  needs: NEEDS,
  review: REVIEW,
  app: APP,
};

/** Drawn inside the running app, in the page's own place (`PageShape`), and for a phone. */
export const IN_PAGE = {
  review: [...REVIEW_PHONE, ...REVIEW],
  reply: REPLY_PHONE,
  needs: NEEDS.map((r) => ({ ...r, when: 'desk' as const })),
  you: YOU,
  person: PERSON,
} satisfies Record<string, Region[]>;
