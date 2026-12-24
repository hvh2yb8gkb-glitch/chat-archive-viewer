import type { InputFile } from '../core/types.ts';
import { t } from '../i18n.ts';
import { dataUrlBytes, drawScene, type Scene } from './scenes.ts';
import voiceUrl from './spraak.mp4?inline';
import videoUrl from './video.mp4?inline';

const SELF = 'jij.voorbeeld';

/**
 * Het verloop van de verzonnen gesprekken: tijd (UTC), afzender, en wat er verstuurd is.
 * Zonder derde deel is het tekst; die teksten staan op volgorde in i18n.ts.
 */
export const SCRIPT = {
  lotte: [
    '2021-05-14 17:20 lotte', '2021-05-14 17:22 ik', '2021-05-14 17:23 lotte', '2021-05-14 17:31 ik photo:stad',
    '2021-09-03 19:05 lotte snap', '2021-09-03 19:06 ik snap', '2021-09-04 08:40 lotte', '2021-09-04 08:52 ik',
    '2022-02-12 14:10 ik photo:sneeuw', '2022-02-12 14:12 lotte', '2022-02-12 14:13 ik',
    '2022-07-08 16:02 lotte', '2022-07-08 16:04 ik', '2022-07-08 16:05 ik', '2022-07-08 16:20 lotte voice',
    '2022-07-09 11:47 lotte', '2022-07-09 11:47 lotte', '2022-07-09 11:49 ik', '2022-07-09 18:31 lotte photo:tent,vuur', '2022-07-09 18:40 ik video',
    '2022-07-10 09:15 lotte', '2022-07-10 09:21 ik', '2022-07-10 20:02 lotte', '2022-07-10 20:03 ik',
  ],
  milan: [
    '2022-03-04 18:01 milan', '2022-03-04 18:03 ik', '2022-03-04 18:04 milan photo:koffie', '2022-03-05 10:11 ik',
    '2022-06-18 15:30 milan layered:strand', '2022-06-18 15:33 ik', '2022-06-18 15:34 milan', '2022-06-19 12:00 milan missing', '2022-06-19 12:04 ik',
  ],
  sara: ['2022-04-02 08:15 ik', '2022-04-02 08:16 sara', '2022-04-02 08:18 sara voice', '2022-06-18 21:10 sara', '2022-06-18 21:12 ik', '2022-07-04 17:45 sara'],
  kamp: [
    '2022-07-07 18:00 sara', '2022-07-07 18:02 milan', '2022-07-07 18:03 wout', '2022-07-07 18:09 ik', '2022-07-08 09:30 wout photo:bos',
    '2022-07-08 09:31 sara', '2022-07-11 10:00 milan photo:meer', '2022-07-11 10:02 ik', '2022-07-11 10:05 sara', '2022-07-11 10:06 wout', '2022-07-11 10:09 milan',
  ],
  wout: ['2021-11-20 13:00 wout', '2021-11-20 13:05 ik', '2021-11-20 13:06 wout video', '2021-11-20 13:07 ik'],
  emma: ['2021-08-30 07:55 emma', '2021-08-30 08:01 ik', '2021-08-30 08:02 emma snap', '2021-12-31 23:01 emma', '2021-12-31 23:02 ik'],
  noah: ['2020-10-10 16:00 noah photo:bos', '2020-10-10 16:04 ik', '2020-10-10 16:05 noah'],
  zomer_2019: ['2019-08-16 19:20 zomer_2019', '2019-08-16 19:22 ik', '2019-08-16 19:25 zomer_2019 photo:strand', '2019-08-16 19:26 ik'],
} satisfies Record<string, string[]>;

const NAMES: Record<string, string> = { lotte: 'Lotte', milan: 'Milan', sara: 'Sara', wout: 'Wout', emma: 'Emma', noah: 'Noah' };
/** Dagen waarop iemand iets stuurde, maar waarvan niet te zien is wie. */
const LOOSE: [string, Scene][] = [['2022-06-18 05:12', 'koffie'], ['2022-07-08 04:40', 'stad']];
const MEMORIES: [string, Scene | 'video', string][] = [
  ['2022-07-09 19:58', 'vuur', '50.4501, 5.9500'], ['2022-07-10 04:32', 'meer', '50.4501, 5.9500'], ['2022-06-18 15:28', 'strand', ''],
  ['2022-02-12 14:05', 'sneeuw', ''], ['2021-12-31 22:59', 'video', ''], ['2021-05-14 17:29', 'stad', '51.0536, 3.7253'],
];

/** Verzonnen export, in het geheugen gemaakt. Ze gaat door dezelfde code als een echte. */
export function makeExample(): InputFile[] {
  const inputs: InputFile[] = [];
  const add = (path: string, content: BlobPart, time: number) => {
    const file = new File([content], path.split('/').at(-1)!, { lastModified: time });
    inputs.push({ file, path });
  };
  const [video, voice] = [dataUrlBytes(videoUrl), dataUrlBytes(voiceUrl)];
  let count = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`;
  const at = (when: string) => Date.parse(`${when.replace(' ', 'T')}:00Z`);

  const chat: Record<string, unknown[]> = {};
  const snap: Record<string, unknown[]> = {};
  for (const [conversation, lines] of Object.entries(SCRIPT)) {
    const texts = [...t.example.talk[conversation as keyof typeof SCRIPT]];
    for (const line of lines) {
      const [day, clock, who, what = 'text'] = line.split(' ') as [string, string, string, string?];
      const [kind, scenes = ''] = what.split(':');
      const time = at(`${day} ${clock}`);
      const ids: string[] = [];
      const media = (ext: string, content: BlobPart) => {
        ids.push(`b~voorbeeld-${++count}`);
        add(`chat_media/${day}_${ids.at(-1)}.${ext}`, content, time);
      };
      if (kind === 'photo') for (const scene of scenes.split(',')) media('jpg', drawScene(scene as Scene));
      if (kind === 'video') media('mp4', video);
      if (kind === 'voice') media('mp4', voice);
      if (kind === 'layered') {
        // Zonder ID in het bericht, zodat ook een onzekere koppeling te zien is.
        const id = uuid();
        add(`chat_media/${day}_media~${id}.jpg`, drawScene(scenes as Scene), time);
        add(`chat_media/${day}_overlay~${id}.png`, drawScene('laag', t.example.layer), time);
      }
      const list = (kind === 'snap' ? snap : chat)[conversation] ??= [];
      list.push({
        From: who === 'ik' ? SELF : who, Created: `${day} ${clock}:00 UTC`, IsSender: who === 'ik',
        'Media Type': { text: 'TEXT', snap: 'IMAGE', voice: 'NOTE' }[kind!] ?? 'MEDIA',
        'Conversation Title': conversation === 'kamp' ? t.example.group : null,
        ...kind !== 'snap' && { Content: kind === 'text' ? texts.shift() ?? '' : '', 'Media IDs': ids.join(' | ') },
      });
    }
  }
  for (const [when, scene] of LOOSE) add(`chat_media/${when.slice(0, 10)}_media~${uuid()}.jpg`, drawScene(scene), at(when));
  const saved = [];
  for (const [when, scene, place] of MEMORIES) {
    const isVideo = scene === 'video';
    add(`memories/${when.slice(0, 10)}_${uuid()}-main.${isVideo ? 'mp4' : 'jpg'}`, isVideo ? video : drawScene(scene), at(when));
    saved.push({ Date: `${when}:00 UTC`, 'Media Type': isVideo ? 'Video' : 'Image', Location: place && `Latitude, Longitude: ${place}` });
  }
  const friends = Object.entries(NAMES).map(([Username, name]) => ({ Username, 'Display Name': name }));
  for (const [name, data] of Object.entries({
    'chat_history.json': chat, 'snap_history.json': snap, 'memories_history.json': { 'Saved Media': saved },
    'friends.json': { Friends: friends, 'Deleted Friends': [{ Username: 'zomer_2019', 'Display Name': '' }] },
    'account.json': { 'Basic Information': { Username: SELF } },
  })) add(`json/${name}`, JSON.stringify(data), Date.UTC(2023, 0, 1));
  return inputs;
}
