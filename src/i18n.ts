import type { Summary } from './core/summary.ts';
import type { ImportStep, ProblemCode } from './core/types.ts';

/** Kiest enkelvoud of meervoud bij een al opgemaakt getal. */
const count = (n: string, one: string, many: string) => `${n} ${n === '1' ? one : many}`;

const nl = {
  title: 'Chatarchief',
  tagline: 'Blader door je eigen Snapchat-export, met berichten, foto\'s en video\'s per persoon.',
  privacy: 'Alles blijft op deze computer: de app heeft geen verbinding met internet en verandert je bestanden niet.',
  chooseZips: 'Kies zips',
  chooseFolder: 'Kies map',
  dropHere: 'Sleep hier al je zip-bestanden tegelijk heen',
  dropMore: 'Een uitgepakte map mag ook.',
  tryExample: 'Bekijk voorbeeld',
  exampleHint: 'Nog geen export? Kijk eerst rond met verzonnen gesprekken.',
  howTo: {
    title: 'Zo vraag je je export aan',
    login: ['Log in op ', ' en kies My Data.'],
    turnOn: 'Zet deze onderdelen aan:',
    period: 'Kies als periode All Time.',
    submit: 'Verstuur de aanvraag. Snapchat mailt je als de export klaar is; dat kan enkele dagen duren.',
    download: 'Download alle zips en kies ze hier samen. Uitpakken hoeft niet.',
  },
  importing: 'Je export wordt ingelezen',
  ready: 'Je archief is klaar',
  openOther: 'Open een andere export',
  switchTo: 'English',
  about: {
    button: 'Over', title: 'Over Chatarchief',
    independent: 'Niet verbonden aan of goedgekeurd door Snap Inc.',
    licenses: 'Deze app gebruikt het lettertype Figtree en de bibliotheek zip.js.',
  },
  example: {
    notice: 'Voorbeeld met verzonnen data', stop: 'Open je eigen export', group: 'Kampgroep', layer: 'eindelijk zon!',
    talk: {
      lotte: [
        'Ben je al in de stad?', 'Bijna, nog twee haltes', 'Ik sta bij de brug', 'Gisteren was echt leuk', 'Moeten we vaker doen',
        'Zo mooi!', 'En steenkoud', 'Morgen om negen uur vertrekken?', 'Ja! Ik neem de slaapmatjes mee', 'En koffie voor onderweg',
        'We zijn er bijna!', 'Heb jij de tent mee?', 'Ja, en de goede haringen deze keer', 'Goed geslapen?', 'Als een roos, op die ene egel na',
        'Beste weekend van het jaar', 'Volgend jaar weer',
      ],
      milan: ['Koffie morgen?', 'Altijd', 'Was gezellig, volgende keer betaal ik', 'Jaloers!', 'Volgende week ga je gewoon mee', 'Die foto zie ik niet meer, stuur je hem nog eens?'],
      sara: ['Hoe laat begint het feest?', 'Om acht uur, maar kom gerust vroeger', 'Heb je de foto\'s van vandaag gezien?', 'Ja, vooral die ene van Milan', 'Tot donderdag!'],
      kamp: ['Wie rijdt er mee vrijdag?', 'Ik heb nog twee plaatsen', 'Ik neem de barbecue mee', 'Dan breng ik het hout', 'Wat een plek', 'Deze houden we erin', 'Volgend jaar een week in plaats van een weekend', 'Ik ben voor', 'Staat genoteerd'],
      wout: ['Kijk wat ik gevonden heb', 'Laat zien!', 'Haha, waar heb je dat vandaan?'],
      emma: ['Succes vandaag op je eerste dag!', 'Dankjewel, spannend', 'Gelukkig nieuwjaar!', 'Jij ook! Morgen samen ontbijten?'],
      noah: ['Waar is dat?', 'Achter het station, je moet het maar weten'],
      zomer_2019: ['Laatste avond hier', 'Zonde, het ging zo snel', 'Die houden we erin'],
    },
  },
  cancel: 'Annuleren',
  cancelled: 'Inlezen geannuleerd.',
  failed: 'Inlezen is mislukt.',
  overview: 'Samenvatting',
  openChats: 'Bekijk chats',
  chats: 'Chats',
  peopleCount: (n: string, one: boolean) => one ? '1 gesprek' : `${n} gesprekken`,
  search: {
    all: 'Zoek een naam of bericht', here: 'Zoek in dit gesprek', names: 'Gesprekken', messages: 'Berichten', busy: 'Zoeken…',
    nothing: 'Niets gevonden.', found: (n: string, one: boolean) => one ? '1 bericht gevonden' : `${n} berichten gevonden`,
    more: 'Toon meer berichten', older: 'Ouder resultaat', newer: 'Nieuwer resultaat', close: 'Zoeken sluiten',
  },
  close: 'Sluiten',
  undo: 'Ongedaan maken',
  undone: 'Ongedaan gemaakt.',
  unlinked: 'Niet gekoppeld',
  unlinkedNote: 'Van deze bestanden is niet zeker bij wie ze horen. Selecteer ze en kies zelf een gesprek.',
  noUnlinked: 'Alles heeft een plek.',
  link: {
    title: (n: string, one: boolean) => one ? 'Waar hoort dit bestand?' : `Waar horen deze ${n} bestanden?`,
    search: 'Zoek een naam', suggested: (one: boolean): string => one ? 'Actief op deze dag' : 'Actief op deze dagen', others: 'Alle andere', all: 'Alle gesprekken',
    nobody: 'Er zijn geen gesprekken in deze export. Kies ook de zip met de map "json", dan kun je hier een persoon kiezen.',
    select: (what: string) => `Selecteer ${what}`, dayOn: 'Selecteer alles', dayOff: 'Selecteer niets',
    selected: (n: string) => `${n} geselecteerd`, choose: 'Kies gesprek', clear: 'Selectie wissen',
    done: (n: string, one: boolean, name: string) => `${one ? '1 bestand' : `${n} bestanden`} gekoppeld aan ${name}.`,
    unlink: 'Hoort hier niet', unlinkedNow: (name: string) => `1 bestand losgekoppeld van ${name}.`, manual: 'Zelf gekoppeld',
  },
  names: {
    button: 'Naam aanpassen', title: 'Namen', hint: 'Van deze gebruikersnamen staat geen naam in de export. Vul zelf een naam in.',
    group: 'Naam van de groep', save: 'Bewaar namen', done: 'Namen aangepast.',
  },
  backup: {
    title: 'Koppelingen en namen', save: 'Koppelingen opslaan', load: 'Koppelingen laden',
    count: (links: string, names: string) => `Zelf aangepast: ${count(links, 'koppeling', 'koppelingen')} en ${count(names, 'naam', 'namen')}.`,
    stored: 'Ze worden bewaard in deze browser. Sla ze ook op als bestand, want browseropslag kan gewist worden.',
    inExample: 'In het voorbeeld wordt niets bewaard.',
    notStored: 'Deze browser bewaart ze niet. Sla ze op als bestand voor je dit venster sluit.',
    contents: 'Het bestand bevat bestandsnamen, gebruikersnamen en je eigen namen, maar geen berichten of foto\'s.',
    loaded: (links: string, names: string) => `${count(links, 'koppeling', 'koppelingen')} en ${count(names, 'naam', 'namen')} geladen.`,
    unused: (n: string) => `${count(n, 'koppeling hoort', 'koppelingen horen')} bij bestanden die niet in deze export zitten.`,
    wrong: 'Dit is geen bestand met koppelingen van deze app.',
    failed: 'Je wijziging kon niet in deze browser bewaard worden. Sla je koppelingen op als bestand.',
  },
  photos: 'Foto\'s',
  dates: {
    open: 'Ga naar datum', month: 'Maand', previous: 'Vorige maand met berichten', next: 'Volgende maand met berichten',
    items: (n: string, one: boolean) => one ? '1 bericht' : `${n} berichten`,
  },
  memories: 'Memories',
  memoriesListed: (listed: string, files: string) => `De export noemt ${listed} Memories, maar bevat er ${files} als bestand.`,
  noMemories: 'Deze export bevat geen bestanden van Memories.',
  looseLayer: 'Losse laag',
  location: (lat: string, lon: string) => `Locatie: ${lat}, ${lon}`,
  back: 'Terug naar de lijst',
  me: 'Ik',
  mediaCounts: (photos: string, videos: string, voice = '') =>
    [photos && (photos === '1' ? '1 foto' : `${photos} foto's`), videos && (videos === '1' ? '1 video' : `${videos} video's`),
      voice && (voice === '1' ? '1 spraakbericht' : `${voice} spraakberichten`)].filter(Boolean).join(', '),
  chatCounts: (messages: string, one: boolean, media: string) =>
    [one ? '1 bericht' : `${messages} berichten`, media].filter(Boolean).join(', '),
  hideSnaps: 'Verberg snaps',
  empty: 'In dit gesprek staan geen berichten.',
  pickChat: 'Kies een gesprek in de lijst.',
  photo: 'Foto',
  video: 'Video',
  voice: 'Spraakbericht',
  sticker: 'Sticker',
  share: 'Gedeelde inhoud',
  snapReceived: 'Snap ontvangen',
  snapSent: 'Snap verstuurd',
  missingMedia: 'Foto of video niet gevonden',
  missingVoice: 'Spraakbericht niet gevonden',
  missingMore: (n: number) => n === 1 ? 'Nog 1 bestand niet gevonden' : `Nog ${n} bestanden niet gevonden`,
  otherMessage: (type: string) => type ? `Melding: ${type}` : 'Leeg bericht',
  unknownSender: 'Tijdstip en afzender onbekend',
  unknownFrom: 'Afzender onbekend',
  scrub: 'Blader op datum',
  undated: 'Datum onbekend',
  cannotShow: 'Kan niet getoond worden',
  viewer: {
    label: 'Media op volledig scherm', previous: 'Vorige', next: 'Volgende', close: 'Sluiten', layer: 'Toon laag',
    inChat: 'Toon in gesprek', save: 'Opslaan', position: (i: string, n: string) => `${i} van ${n}`,
    cannotPlay: 'Deze browser kan dit bestand niet tonen. Sla het op en open het met een ander programma.',
    why: {
      time: 'Gekoppeld via het tijdstip',
      day: 'Gekoppeld omdat alleen dit gesprek op die dag media mist',
    },
  },
  steps: { index: 'Bestanden zoeken', read: 'JSON uitpakken', parse: 'Berichten verwerken', match: 'Media koppelen' } satisfies Record<ImportStep, string>,
  summary: {
    people: ['persoon', 'personen'], groups: ['groep', 'groepen'], messages: ['bericht', 'berichten'],
    photos: ['foto', 'foto\'s'], videos: ['video', 'video\'s'], voice: ['spraakbericht', 'spraakberichten'],
  },
  whereMedia: (n: string) => `Waar staan de ${n} mediabestanden?`,
  places: {
    certain: ['Zeker', 'gekoppeld via het media-ID'],
    manual: ['Zelf gekoppeld', 'door jou bij een gesprek gezet'],
    almost: ['Bijna zeker', 'gekoppeld via het tijdstip'],
    probable: ['Waarschijnlijk', 'controleer deze zelf'],
    unlinked: ['Niet gekoppeld', 'geef ze zelf een plek'],
    memories: ['Memories', 'horen niet bij een gesprek'],
    layers: ['Lagen', 'tekst of stickers bij een foto of video'],
    helpers: ['Hulpbestanden', 'miniaturen en metadata, niet los getoond'],
  } satisfies Record<keyof Summary['places'], [string, string]>,
  timeCheck: (same: string, total: string, reliable: boolean) => reliable
    ? `Tijdstippen kloppen: ${same} van ${total} controles wezen hetzelfde gesprek aan.`
    : `Tijdstippen zijn niet betrouwbaar genoeg (${same} van ${total} controles klopten). Koppelingen op tijd heten daarom "Waarschijnlijk".`,
  attention: 'Let op',
  notes: { skipped: 'kapotte items overgeslagen', undated: 'berichten zonder datum', duplicates: 'dubbele bestanden één keer geteld' },
  problems: {
    'zip-unreadable': 'Deze zip kan niet gelezen worden',
    'zip-encrypted': 'Deze zip heeft een wachtwoord',
    'parts-missing': 'Er ontbreken delen',
    'several-exports': 'Dit zijn delen van verschillende exports',
    'no-json': 'Er is geen chatgeschiedenis gevonden',
    'html-only': 'Deze export bevat alleen HTML. Vraag hem opnieuw aan met "Export JSON Files" aan.',
    'json-unreadable': 'Dit bestand is beschadigd',
    'json-too-big': 'Dit bestand is te groot voor de browser',
    'json-shape': 'Dit bestand heeft een onbekende opbouw',
    'folder-times': 'De tijden van de uitgepakte bestanden zijn niet bruikbaar. Kies de zips zelf, dan kunnen meer foto\'s gekoppeld worden.',
  } satisfies Record<ProblemCode, string>,
};

const en: typeof nl = {
  title: 'Chat archive',
  tagline: 'Browse your own Snapchat export, with messages, photos and videos per person.',
  privacy: 'Everything stays on this computer: the app has no connection to the internet and does not change your files.',
  chooseZips: 'Choose zips',
  chooseFolder: 'Choose folder',
  dropHere: 'Drop all your zip files here at once',
  dropMore: 'An unpacked folder works too.',
  tryExample: 'View example',
  exampleHint: 'No export yet? Look around with made-up conversations first.',
  howTo: {
    title: 'How to request your export',
    login: ['Log in at ', ' and choose My Data.'],
    turnOn: 'Turn on these options:',
    period: 'Choose All Time as the period.',
    submit: 'Submit the request. Snapchat emails you when the export is ready, which can take several days.',
    download: 'Download all zips and choose them here together. There is no need to unpack them.',
  },
  importing: 'Reading your export',
  ready: 'Your archive is ready',
  openOther: 'Open another export',
  switchTo: 'Nederlands',
  about: {
    button: 'About', title: 'About Chat archive',
    independent: 'Not affiliated with or endorsed by Snap Inc.',
    licenses: 'This app uses the Figtree font and the zip.js library.',
  },
  example: {
    notice: 'Example with made-up data', stop: 'Open your own export', group: 'Camp crew', layer: 'sun at last!',
    talk: {
      lotte: [
        'Are you in town yet?', 'Almost, two more stops', 'I am at the bridge', 'Yesterday was so much fun', 'We should do that more often',
        'So pretty!', 'And freezing', 'Leaving at nine tomorrow?', 'Yes! I will bring the sleeping mats', 'And coffee for the road',
        'We are almost there!', 'Did you bring the tent?', 'Yes, and the good pegs this time', 'Slept well?', 'Like a log, apart from that hedgehog',
        'Best weekend of the year', 'Again next year',
      ],
      milan: ['Coffee tomorrow?', 'Always', 'That was nice, next time is on me', 'Jealous!', 'Next week you are coming along', 'I cannot see that photo any more, can you send it again?'],
      sara: ['What time does the party start?', 'At eight, but feel free to come early', 'Did you see the photos from today?', 'Yes, especially that one from Milan', 'See you Thursday!'],
      kamp: ['Who needs a ride on Friday?', 'I have two seats left', 'I will bring the barbecue', 'Then I will bring the wood', 'What a place', 'This one is a keeper', 'A week instead of a weekend next year', 'I am in', 'Noted'],
      wout: ['Look what I found', 'Show me!', 'Haha, where did you get that?'],
      emma: ['Good luck on your first day!', 'Thank you, exciting', 'Happy new year!', 'You too! Breakfast together tomorrow?'],
      noah: ['Where is that?', 'Behind the station, if you know you know'],
      zomer_2019: ['Last night here', 'Such a shame, it went by so fast', 'This one is a keeper'],
    },
  },
  cancel: 'Cancel',
  cancelled: 'Import cancelled.',
  failed: 'Import failed.',
  overview: 'Summary',
  openChats: 'View chats',
  chats: 'Chats',
  peopleCount: (n, one) => one ? '1 conversation' : `${n} conversations`,
  search: {
    all: 'Search for a name or message', here: 'Search this conversation', names: 'Conversations', messages: 'Messages', busy: 'Searching…',
    nothing: 'Nothing found.', found: (n, one) => one ? '1 message found' : `${n} messages found`,
    more: 'Show more messages', older: 'Older result', newer: 'Newer result', close: 'Close search',
  },
  close: 'Close',
  undo: 'Undo',
  undone: 'Undone.',
  unlinked: 'Not matched',
  unlinkedNote: 'It is not certain who these files belong to. Select them and choose a conversation yourself.',
  noUnlinked: 'Everything has a place.',
  link: {
    title: (n, one) => one ? 'Where does this file belong?' : `Where do these ${n} files belong?`,
    search: 'Search for a name', suggested: one => one ? 'Active on this day' : 'Active on these days', others: 'All others', all: 'All conversations',
    nobody: 'There are no conversations in this export. Also choose the zip with the "json" folder, then you can pick a person here.',
    select: what => `Select ${what}`, dayOn: 'Select all', dayOff: 'Select none',
    selected: n => `${n} selected`, choose: 'Choose conversation', clear: 'Clear selection',
    done: (n, one, name) => `${one ? '1 file' : `${n} files`} linked to ${name}.`,
    unlink: 'Does not belong here', unlinkedNow: name => `1 file unlinked from ${name}.`, manual: 'Linked by you',
  },
  names: {
    button: 'Edit name', title: 'Names', hint: 'The export has no name for these usernames. Enter a name yourself.',
    group: 'Name of the group', save: 'Save names', done: 'Names changed.',
  },
  backup: {
    title: 'Links and names', save: 'Save links', load: 'Load links',
    count: (links, names) => `Changed by you: ${count(links, 'link', 'links')} and ${count(names, 'name', 'names')}.`,
    stored: 'They are kept in this browser. Save them as a file too, because browser storage can be cleared.',
    inExample: 'Nothing is kept in the example.',
    notStored: 'This browser does not keep them. Save them as a file before you close this window.',
    contents: 'The file contains file names, usernames and your own names, but no messages or photos.',
    loaded: (links, names) => `${count(links, 'link', 'links')} and ${count(names, 'name', 'names')} loaded.`,
    unused: n => `${count(n, 'link belongs', 'links belong')} to files that are not in this export.`,
    wrong: 'This is not a file with links from this app.',
    failed: 'Your change could not be kept in this browser. Save your links as a file.',
  },
  photos: 'Photos',
  dates: {
    open: 'Go to date', month: 'Month', previous: 'Previous month with messages', next: 'Next month with messages',
    items: (n, one) => one ? '1 message' : `${n} messages`,
  },
  memories: 'Memories',
  memoriesListed: (listed, files) => `The export lists ${listed} Memories, but contains ${files} as a file.`,
  noMemories: 'This export contains no Memories files.',
  looseLayer: 'Separate layer',
  location: (lat, lon) => `Location: ${lat}, ${lon}`,
  back: 'Back to the list',
  me: 'Me',
  mediaCounts: (photos, videos, voice = '') =>
    [photos && (photos === '1' ? '1 photo' : `${photos} photos`), videos && (videos === '1' ? '1 video' : `${videos} videos`),
      voice && (voice === '1' ? '1 voice message' : `${voice} voice messages`)].filter(Boolean).join(', '),
  chatCounts: (messages, one, media) =>
    [one ? '1 message' : `${messages} messages`, media].filter(Boolean).join(', '),
  hideSnaps: 'Hide snaps',
  empty: 'This conversation has no messages.',
  pickChat: 'Choose a conversation from the list.',
  photo: 'Photo',
  video: 'Video',
  voice: 'Voice message',
  sticker: 'Sticker',
  share: 'Shared content',
  snapReceived: 'Snap received',
  snapSent: 'Snap sent',
  missingMedia: 'Photo or video not found',
  missingVoice: 'Voice message not found',
  missingMore: n => n === 1 ? '1 more file not found' : `${n} more files not found`,
  otherMessage: type => type ? `Notice: ${type}` : 'Empty message',
  unknownSender: 'Time and sender unknown',
  unknownFrom: 'Sender unknown',
  scrub: 'Browse by date',
  undated: 'Date unknown',
  cannotShow: 'Cannot be shown',
  viewer: {
    label: 'Media in full screen', previous: 'Previous', next: 'Next', close: 'Close', layer: 'Show layer',
    inChat: 'Show in conversation', save: 'Save', position: (i, n) => `${i} of ${n}`,
    cannotPlay: 'This browser cannot show this file. Save it and open it with another program.',
    why: {
      time: 'Matched by time',
      day: 'Matched because only this conversation is missing media on that day',
    },
  },
  steps: { index: 'Finding files', read: 'Unpacking JSON', parse: 'Processing messages', match: 'Matching media' },
  summary: {
    people: ['person', 'people'], groups: ['group', 'groups'], messages: ['message', 'messages'],
    photos: ['photo', 'photos'], videos: ['video', 'videos'], voice: ['voice message', 'voice messages'],
  },
  whereMedia: n => `Where are the ${n} media files?`,
  places: {
    certain: ['Certain', 'matched by media ID'],
    manual: ['Linked by you', 'placed in a conversation by you'],
    almost: ['Almost certain', 'matched by time'],
    probable: ['Probable', 'check these yourself'],
    unlinked: ['Not matched', 'place them yourself'],
    memories: ['Memories', 'not part of a conversation'],
    layers: ['Layers', 'text or stickers on a photo or video'],
    helpers: ['Helper files', 'thumbnails and metadata, not shown separately'],
  },
  timeCheck: (same, total, reliable) => reliable
    ? `Times are correct: ${same} of ${total} checks pointed to the same conversation.`
    : `Times are not reliable enough (${same} of ${total} checks were right), so matches by time are called "Probable".`,
  attention: 'Please note',
  notes: { skipped: 'damaged items skipped', undated: 'messages without a date', duplicates: 'duplicate files counted once' },
  problems: {
    'zip-unreadable': 'This zip cannot be read',
    'zip-encrypted': 'This zip has a password',
    'parts-missing': 'Some parts are missing',
    'several-exports': 'These are parts of different exports',
    'no-json': 'No chat history was found',
    'html-only': 'This export only contains HTML. Request it again with "Export JSON Files" turned on.',
    'json-unreadable': 'This file is damaged',
    'json-too-big': 'This file is too big for the browser',
    'json-shape': 'This file has an unknown structure',
    'folder-times': 'The times of the unpacked files cannot be used. Choose the zips themselves to match more photos.',
  },
};

type Language = 'nl' | 'en';
const CHOICE = 'chatarchief-taal';

function chosenLanguage(): Language {
  let choice: string | null = null;
  // Sommige browsers weigeren opslag voor een lokaal bestand; dan staat de keuze in het adres.
  try { choice = localStorage.getItem(CHOICE); } catch { /* niet beschikbaar */ }
  choice ??= location.hash.slice(1);
  return choice === 'nl' || choice === 'en' ? choice : navigator.language.toLowerCase().startsWith('nl') ? 'nl' : 'en';
}

/** Alle teksten worden bij het openen gekozen, dus wisselen van taal opent de pagina opnieuw. */
export function switchLanguage(): void {
  const next = language === 'nl' ? 'en' : 'nl';
  try { localStorage.setItem(CHOICE, next); } catch { location.hash = next; }
  location.reload();
}

export const language = chosenLanguage();
/** Voor datums en getallen: de streek van de gebruiker, zoals nl-BE of en-GB, als die bij de taal past. */
export const locale = navigator.languages.find(l => l.toLowerCase().startsWith(language)) ?? language;
export const t = { nl, en }[language];
