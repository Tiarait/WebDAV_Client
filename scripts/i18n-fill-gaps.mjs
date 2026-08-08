#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const langDir = join(root, 'packages/ui/src/lang');
const todoDir = join(root, 'scripts/i18n-todo');
const patchDir = join(root, 'scripts/i18n-patches');
const locales = ['bg', 'de', 'fr', 'nl', 'pl', 'pt', 'hi', 'vi', 'es', 'ja', 'ko', 'zh', 'ru', 'uk'];
const intentionalEnglish = new Set(['ConnectTitle', 'ETag', 'OK']);

// Values here are deliberately keyed by the English message, rather than by an
// unstable source-file line number. Keep printf-style placeholders unchanged.
const translations = {
  bg: {
    '%d files': '%d файла', '%d files, %d folders': '%d файла, %d папки', '%d folders': '%d папки',
    '%d hours ago': 'преди %d часа', '%d items': '%d елемента', '%d minutes ago': 'преди %d минути',
    Accent: 'Акцент', 'Accent 2': 'Акцент 2', 'Add server': 'Добавяне на сървър', Appearance: 'Външен вид',
    Apply: 'Приложи', 'Archive exceeds preview size limit (%s).': 'Архивът надвишава ограничението за размер за преглед (%s).',
    'Archive is %s. Preview requires downloading the file (limit %s).': 'Архивът е %s. За преглед е нужно изтегляне на файла (ограничение %s).',
    Array: 'Масив', 'Ask before opening text files larger than this.': 'Питай преди отваряне на текстови файлове, по-големи от това.',
    Back: 'Назад', Background: 'Фон', Bitrate: 'Побитова скорост', 'Borders & dividers': 'Рамки и разделители',
    'Browse archive': 'Преглед на архив', Camera: 'Камера', Cancel: 'Отказ', 'Cancel search': 'Отказ на търсенето',
    'Cancel selection': 'Отказ на избора', Canceled: 'Отказано', 'Cannot drop here': 'Не може да се пусне тук',
    'Cannot move a folder into itself or its subfolder': 'Не може да преместите папка в нея самата или нейна подпапка',
    'Cannot move to the same location': 'Не може да се премести на същото място',
    'Caps apply when the browser must hold a file in memory. Streamed video/audio/images and native downloads are not limited here. Search has no size/folder cap — use Stop.': 'Ограниченията важат, когато браузърът трябва да държи файл в паметта. Поточното видео/аудио/изображения и системните изтегляния не са ограничени тук. Търсенето няма ограничение за размер/папки — използвайте Спиране.',
    Cards: 'Карти', Changed: 'Променено', Characters: 'Знаци', Choose: 'Избери',
    'Choose a preset or customize the color scheme': 'Изберете готова настройка или персонализирайте цветовата схема',
    Clear: 'Изчисти', Close: 'Затвори', 'Color Palette': 'Цветова палитра', Confirm: 'Потвърди',
    'Confirm before copying large files between servers.': 'Потвърждавайте преди копиране на големи файлове между сървъри.',
    ConnectErrEmptyUrl: 'Моля, въведете URL адрес на сървъра', ConnectPassword: 'Парола', ConnectServerUrl: 'URL адрес на сървъра',
    ConnectUser: 'Потребител', Copied: 'Копирано', Copy: 'Копирай', Created: 'Създадено',
    'Cross-server blob fallback (MiB)': 'Резервен blob между сървъри (MiB)', 'Cross-server warn (MiB)': 'Предупреждение между сървъри (MiB)',
    Cut: 'Изрежи', 'Dark theme': 'Тъмна тема', Date: 'Дата', 'Date taken': 'Дата на заснемане',
    DavErrPreconditionFailed: 'Файлът е променен на сървъра', DavErrPreconditionFailedDetail: 'Този файл е променен, докато го редактирахте. Да презаредите версията от сървъра или да я презапишете?',
    Delete: 'Изтрий', 'Delete %d items?': 'Да се изтрият ли %d елемента?', Dimensions: 'Размери', Done: 'Готово',
    Download: 'Изтегли', 'Download all files': 'Изтегляне на файлове', 'Download blob fallback (MiB)': 'Резервен blob за изтегляне (MiB)',
    Downloading: 'Изтегляне', 'Drop into %s': 'Пуснете в %s', 'Drop to parent folder': 'Пуснете в родителската папка',
    Duration: 'Продължителност', Edit: 'Редактирай', 'Editor max (MiB)': 'Максимум за редактора (MiB)',
    'Editor soft warn (MiB)': 'Меко предупреждение за редактора (MiB)', 'Exit fullscreen': 'Изход от цял екран',
    Extension: 'Разширение', Failed: 'Неуспешно', File: 'Файл', 'File "%s" already exists in destination.': 'Файлът „%s“ вече съществува в местоназначението.',
    'File exists': 'Файлът съществува', 'File is too large to copy between servers in the browser (%s).': 'Файлът е твърде голям за копиране между сървъри в браузъра (%s).',
    'File is too large to download in the browser (%s).': 'Файлът е твърде голям за изтегляне в браузъра (%s).',
    'File is too large to drag out (%s) — use Download instead': 'Файлът е твърде голям за изтегляне с плъзгане (%s) — използвайте Изтегляне',
    'File is too large to extract in the browser (%s).': 'Файлът е твърде голям за разархивиране в браузъра (%s).',
    'File is too large to preview in the browser (%s).': 'Файлът е твърде голям за преглед в браузъра (%s).',
    Files: 'Файлове', Folder: 'Папка', Folders: 'Папки', Format: 'Формат', 'Found %d items': 'Намерени са %d елемента',
    'Found %d items (stopped)': 'Намерени са %d елемента (спряно)', 'Found %d · scanning %d folders': 'Намерени са %d · сканират се %d папки',
    'Frame rate': 'Честота на кадрите', Free: 'Свободно', 'Free space': 'Свободно място', Fullscreen: 'Цял екран',
    'Grid view': 'Мрежов изглед', 'Hide panel': 'Скрий панела', 'Hide password': 'Скрий паролата', Home: 'Начало',
    'Inside archive': 'В архива', 'Item menu': 'Меню на елемента', Language: 'Език', Lines: 'Редове', 'List view': 'Списъчен изглед',
    'Listing thumbs (MiB)': 'Миниатюри в списъка (MiB)', 'Loading…': 'Зареждане…', Location: 'Местоположение',
    'Max size when a full file must be buffered (text extract, archive entry). Streamed media ignores this.': 'Максимален размер, когато целият файл трябва да се буферира (извличане на текст, запис в архив). Поточните медии не се влияят.',
    Menu: 'Меню', Mirrored: 'Огледално', Modified: 'Променено', More: 'Още', Move: 'Премести', 'Move or copy': 'Преместване/копиране в…',
    'Move to…': 'Преместване в…', Name: 'Име', New: 'Нов', 'New file': 'Нов файл', 'New folder': 'Нова папка', Next: 'Напред',
    'No results': 'Няма резултати', 'No subfolders': 'Няма подпапки', Object: 'Обект',
    'Only when the browser cannot stream to disk (e.g. archive extract).': 'Само когато браузърът не може да предава поточно към диска (напр. разархивиране).',
    'Opacity Settings': 'Настройки за непрозрачност', Open: 'Отвори', Orientation: 'Ориентация', Overwrite: 'Презапиши',
    'PDF version': 'Версия на PDF', Paste: 'Постави', 'Paste here': 'Постави тук', Permissions: 'Разрешения', Preview: 'Преглед',
    'Preview / archive blob (MiB)': 'Blob за преглед / архив (MiB)', Previous: 'Предишен', Properties: 'Свойства', 'Quota used': 'Използвана квота',
    Refresh: 'Обнови', 'Refuse to open text files larger than this.': 'Отказвай отваряне на текстови файлове, по-големи от това.',
    Reload: 'Презареди', 'Remove server': 'Премахни сървъра', 'Remove server?': 'Да се премахне ли този сървър от списъка?',
    Rename: 'Преименувай', Reorder: 'Плъзнете за пренареждане', Replace: 'Замени', 'Resize height': 'Промени височината',
    'Rotated 180°': 'Завъртяно на 180°', 'Rotated 90° CCW': 'Завъртяно на 90° обратно на часовниковата стрелка',
    'Rotated 90° CW': 'Завъртяно на 90° по часовниковата стрелка', Save: 'Запази', Saved: 'Запазено', Search: 'Търсене',
    'Search everywhere': 'Търсене навсякъде', 'Search files and folders…': 'Търсене на файлове и папки…', 'Search in this folder': 'Търсене в тази папка',
    'Search stopped': 'Търсенето е спряно', 'Searching…': 'Търсене…', 'Searching… %d folders': 'Търсене… %d папки', Select: 'Избери',
    'Select all': 'Избери всички', 'Selected: %d': 'Избрани: %d',
    'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': 'Сървърът не поддържа частично изтегляне (HTTP Range). Прегледът на архива е отменен, за да не се изтегли целият файл.',
    Settings: 'Настройки', 'Show panel': 'Покажи панела', 'Show password': 'Покажи паролата', Sidebar: 'Странична лента',
    Size: 'Размер', 'Size caps for preview, editor, transfers': 'Ограничения за размер за преглед, редактор и прехвърляния',
    Skip: 'Пропусни', 'Skip image thumbnails larger than this.': 'Пропускай миниатюри на изображения, по-големи от това.',
    'Some files already exist in this folder. Replace all existing files?': 'Някои файлове вече съществуват в тази папка. Да се заменят ли всички съществуващи файлове?',
    Sort: 'Сортиране', Structure: 'Структура', 'Surface 1': 'Повърхност 1', 'Surface 2': 'Повърхност 2', 'Surface 3': 'Повърхност 3',
    Text: 'Текст', 'This file is large (%s). Copying between servers may take a while. Continue?': 'Този файл е голям (%s). Копирането между сървъри може да отнеме време. Продължаване?',
    'This file is large (%s). Copying between servers may use a lot of memory. Continue?': 'Този файл е голям (%s). Копирането между сървъри може да използва много памет. Продължаване?',
    'This file is large (%s). Copying between servers will use a temporary disk buffer. Continue?': 'Този файл е голям (%s). Копирането между сървъри ще използва временен буфер на диска. Продължаване?',
    'Toggle menu': 'Превключи менюто', Toolbar: 'Лента с инструменти', Topbar: 'Горна лента', Type: 'Тип', 'Type to search': 'Пишете за търсене',
    Upload: 'Качване', 'Upload files': 'Качване на файлове', 'Upload folder': 'Качване на папка', 'Upload this file?': 'Да се качи ли този файл?',
    Uploading: 'Качване', View: 'Изглед', 'View box': 'Поле за изглед',
    'When streaming is unavailable (Safari). Prefer OPFS disk bridge when possible.': 'Когато поточното предаване не е налично (Safari). Предпочитайте дисковия мост OPFS, когато е възможно.',
    Words: 'Думи', 'Yesterday, %s': 'Вчера, %s', keys: 'ключове'
  },
  de: { Array: 'Feld', Bitrate: 'Bitrate', Cyan: 'Zyan', Diff: 'Unterschiede', Feedback: 'Feedback', Format: 'Formatierung', Indigo: 'Indigoblau', Limits: 'Grenzwerte', Link: 'Link', Name: 'Name', Optional: 'Optional', Orange: 'Orange', Perf: 'Leistung', System: 'System', Tag: 'Schlagwort', Tags: 'Tags', Text: 'Text' },
  fr: { Accent: 'Couleur d’accent', 'Accent 2': 'Couleur d’accent 2', 'Archive exceeds preview size limit (%s).': 'L’archive dépasse la limite de taille pour l’aperçu (%s).', 'Archive is %s. Preview requires downloading the file (limit %s).': 'L’archive fait %s. L’aperçu nécessite de télécharger le fichier (limite %s).', Cyan: 'Bleu cyan', Date: 'Date', Diff: 'Différences', Extension: 'Suffixe de fichier', 'File is too large to preview in the browser (%s).': 'Le fichier est trop volumineux pour être prévisualisé dans le navigateur (%s).', Format: 'Mise en forme', Indigo: 'Bleu indigo', Menu: 'Options', Orange: 'Orange', Orientation: 'Orientation', Perf: 'Performances', Permissions: 'Autorisations', Rose: 'Rose', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': 'Le serveur ne prend pas en charge le téléchargement partiel (HTTP Range). L’aperçu de l’archive a été annulé pour éviter de télécharger le fichier entier.', Source: 'Source', Structure: 'Structure', 'Surface 1': 'Surface 1', 'Surface 2': 'Surface 2', 'Surface 3': 'Surface 3', Violet: 'Pourpre' },
  nl: { '%d items': '%d items', Accent: 'Accentkleur', 'Accent 2': 'Accentkleur 2', Account: 'Gebruikersaccount', Amber: 'Barnsteen', 'Archive exceeds preview size limit (%s).': 'Archief overschrijdt de maximale grootte voor voorvertoning (%s).', 'Archive is %s. Preview requires downloading the file (limit %s).': 'Het archief is %s. Voor een voorvertoning moet het bestand worden gedownload (limiet %s).', Array: 'Reeks', 'Ask before opening text files larger than this.': 'Vraag voordat tekstbestanden groter dan dit worden geopend.', Camera: 'Fototoestel', 'Caps apply when the browser must hold a file in memory. Streamed video/audio/images and native downloads are not limited here. Search has no size/folder cap — use Stop.': 'Limieten gelden wanneer de browser een bestand in het geheugen moet houden. Gestreamde video/audio/afbeeldingen en systeemeigen downloads zijn hier niet beperkt. Zoeken heeft geen limiet voor grootte/mappen — gebruik Stoppen.', 'Confirm before copying large files between servers.': 'Vraag bevestiging voordat grote bestanden tussen servers worden gekopieerd.', 'Cross-server blob fallback (MiB)': 'Blob-terugval tussen servers (MiB)', 'Cross-server warn (MiB)': 'Waarschuwing tussen servers (MiB)', Diff: 'Verschil', 'Download blob fallback (MiB)': 'Blob-terugval voor downloaden (MiB)', 'Editor max (MiB)': 'Maximum voor editor (MiB)', 'Editor soft warn (MiB)': 'Zachte waarschuwing voor editor (MiB)', Feedback: 'Feedback', 'File is too large to preview in the browser (%s).': 'Bestand is te groot voor voorvertoning in de browser (%s).', Help: 'Help', Indigo: 'Indigoblauw', Link: 'Link', 'Listing thumbs (MiB)': 'Miniaturen in lijst (MiB)', 'Max size when a full file must be buffered (text extract, archive entry). Streamed media ignores this.': 'Maximale grootte wanneer een volledig bestand moet worden gebufferd (tekstextract, archiefitem). Gestreamde media negeren dit.', Menu: 'Opties', Object: 'Object', 'Only when the browser cannot stream to disk (e.g. archive extract).': 'Alleen wanneer de browser niet naar schijf kan streamen (bijv. archief uitpakken).', Perf: 'Prestaties', 'Preview / archive blob (MiB)': 'Blob voor voorvertoning / archief (MiB)', 'Refuse to open text files larger than this.': 'Weiger tekstbestanden groter dan dit te openen.', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': 'Server ondersteunt geen gedeeltelijke download (HTTP Range). De archiefvoorvertoning is geannuleerd om het downloaden van het hele bestand te voorkomen.', 'Skip image thumbnails larger than this.': 'Sla afbeeldingsminiaturen groter dan dit over.', Tag: 'Label', Tags: 'Tags', Violet: 'Paars', 'When streaming is unavailable (Safari). Prefer OPFS disk bridge when possible.': 'Wanneer streamen niet beschikbaar is (Safari). Gebruik indien mogelijk de OPFS-schijfbrug.' },
  pl: {},
  pt: {},
  hi: {},
  vi: {},
  es: {},
  ja: {},
  ko: {},
  zh: {},
  ru: { anonymous: 'анонимно' },
  uk: { anonymous: 'анонімно' }
};

// Shared remaining UI strings, supplied once per language to avoid English
// fallbacks in the locale-specific gap lists.
Object.assign(translations.pl, {
  'Archive exceeds preview size limit (%s).': 'Archiwum przekracza limit rozmiaru podglądu (%s).', 'Archive is %s. Preview requires downloading the file (limit %s).': 'Archiwum ma %s. Podgląd wymaga pobrania pliku (limit %s).', 'Ask before opening text files larger than this.': 'Pytaj przed otwarciem plików tekstowych większych niż ten rozmiar.', Bitrate: 'Szybkość transmisji', 'Caps apply when the browser must hold a file in memory. Streamed video/audio/images and native downloads are not limited here. Search has no size/folder cap — use Stop.': 'Limity obowiązują, gdy przeglądarka musi przechowywać plik w pamięci. Strumieniowane wideo/audio/obrazy i natywne pobieranie nie są tu ograniczone. Wyszukiwanie nie ma limitu rozmiaru/liczby folderów — użyj Zatrzymaj.', 'Confirm before copying large files between servers.': 'Potwierdzaj przed kopiowaniem dużych plików między serwerami.', 'Cross-server blob fallback (MiB)': 'Awaryjny blob między serwerami (MiB)', 'Cross-server warn (MiB)': 'Ostrzeżenie między serwerami (MiB)', 'Download blob fallback (MiB)': 'Awaryjny blob pobierania (MiB)', 'Editor max (MiB)': 'Maksimum edytora (MiB)', 'Editor soft warn (MiB)': 'Łagodne ostrzeżenie edytora (MiB)', 'File is too large to preview in the browser (%s).': 'Plik jest zbyt duży do podglądu w przeglądarce (%s).', Folder: 'Katalog', Format: 'Formatowanie', Link: 'Łącze', 'Listing thumbs (MiB)': 'Miniatury listy (MiB)', 'Max size when a full file must be buffered (text extract, archive entry). Streamed media ignores this.': 'Maksymalny rozmiar, gdy cały plik musi być buforowany (wyodrębnianie tekstu, wpis archiwum). Media strumieniowane ignorują to ustawienie.', Menu: 'Opcje', 'Only when the browser cannot stream to disk (e.g. archive extract).': 'Tylko gdy przeglądarka nie może przesyłać strumieniowo na dysk (np. rozpakowanie archiwum).', 'Preview / archive blob (MiB)': 'Blob podglądu / archiwum (MiB)', 'Refuse to open text files larger than this.': 'Odmawiaj otwierania plików tekstowych większych niż ten rozmiar.', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': 'Serwer nie obsługuje częściowego pobierania (HTTP Range). Podgląd archiwum anulowano, aby uniknąć pobierania całego pliku.', 'Skip image thumbnails larger than this.': 'Pomiń miniatury obrazów większe niż ten rozmiar.', Stop: 'Zatrzymaj', System: 'System', Tag: 'Etykieta', 'When streaming is unavailable (Safari). Prefer OPFS disk bridge when possible.': 'Gdy przesyłanie strumieniowe jest niedostępne (Safari), preferuj most dyskowy OPFS, jeśli to możliwe.'
});

const commonGaps = {
  pt: ['Arquivo excede o limite de tamanho de pré-visualização (%s).', 'O arquivo tem %s. A pré-visualização requer baixar o arquivo (limite %s).', 'Perguntar antes de abrir ficheiros de texto maiores do que isto.', 'Os limites aplicam-se quando o navegador tem de manter um ficheiro na memória. Vídeo/áudio/imagens transmitidos e transferências nativas não são limitados aqui. A pesquisa não tem limite de tamanho/pastas — use Parar.', 'Confirmar antes de copiar ficheiros grandes entre servidores.', 'Fallback de blob entre servidores (MiB)', 'Aviso entre servidores (MiB)', 'Fallback de blob de transferência (MiB)', 'Máximo do editor (MiB)', 'Aviso suave do editor (MiB)', 'O ficheiro é demasiado grande para pré-visualizar no navegador (%s).', 'Miniaturas da lista (MiB)', 'Tamanho máximo quando um ficheiro completo tem de ser colocado em buffer (extração de texto, entrada de arquivo). A multimédia transmitida ignora isto.', 'Apenas quando o navegador não consegue transmitir para o disco (por exemplo, extração de arquivo).', 'Blob de pré-visualização / arquivo (MiB)', 'Recusar abrir ficheiros de texto maiores do que isto.', 'O servidor não suporta transferência parcial (HTTP Range). A pré-visualização do arquivo foi cancelada para evitar transferir o ficheiro inteiro.', 'Ignorar miniaturas de imagem maiores do que isto.', 'Limites de tamanho para pré-visualização, editor e transferências', 'Este ficheiro é grande (%s). Copiar entre servidores pode demorar algum tempo. Continuar?', 'Este ficheiro é grande (%s). Copiar entre servidores pode usar muita memória. Continuar?', 'Este ficheiro é grande (%s). Copiar entre servidores usará um buffer temporário em disco. Continuar?', 'Quando a transmissão não está disponível (Safari), prefira a ponte de disco OPFS quando possível.'],
  hi: ['संग्रह पूर्वावलोकन आकार सीमा (%s) से अधिक है।', 'संग्रह %s का है। पूर्वावलोकन के लिए फ़ाइल डाउनलोड करनी होगी (सीमा %s)।', 'इससे बड़ी पाठ फ़ाइलें खोलने से पहले पूछें।', 'सीमाएँ तब लागू होती हैं जब ब्राउज़र को फ़ाइल को स्मृति में रखना होता है। स्ट्रीम किए गए वीडियो/ऑडियो/चित्र और मूल डाउनलोड यहाँ सीमित नहीं हैं। खोज की कोई आकार/फ़ोल्डर सीमा नहीं है — रोकें का उपयोग करें।', 'सर्वरों के बीच बड़ी फ़ाइलें कॉपी करने से पहले पुष्टि करें।', 'सर्वर-पार ब्लॉब विकल्प (MiB)', 'सर्वर-पार चेतावनी (MiB)', 'डाउनलोड ब्लॉब विकल्प (MiB)', 'संपादक अधिकतम (MiB)', 'संपादक हल्की चेतावनी (MiB)', 'ब्राउज़र में पूर्वावलोकन के लिए फ़ाइल बहुत बड़ी है (%s)।', 'सूची थंबनेल (MiB)', 'अधिकतम आकार जब पूरी फ़ाइल को बफर करना हो (पाठ निष्कर्षण, संग्रह प्रविष्टि)। स्ट्रीम किया गया मीडिया इसे अनदेखा करता है।', 'केवल तब जब ब्राउज़र डिस्क पर स्ट्रीम नहीं कर सकता (जैसे, संग्रह निकालना)।', 'पूर्वावलोकन / संग्रह ब्लॉब (MiB)', 'इससे बड़ी पाठ फ़ाइलें खोलने से मना करें।', 'सर्वर आंशिक डाउनलोड (HTTP Range) का समर्थन नहीं करता। पूरी फ़ाइल डाउनलोड होने से बचाने के लिए संग्रह पूर्वावलोकन रद्द कर दिया गया।', 'इससे बड़े चित्र थंबनेल छोड़ें।', 'पूर्वावलोकन, संपादक और स्थानांतरण के लिए आकार सीमाएँ', 'यह फ़ाइल बड़ी है (%s)। सर्वरों के बीच कॉपी करने में समय लग सकता है। जारी रखें?', 'यह फ़ाइल बड़ी है (%s)। सर्वरों के बीच कॉपी करने में बहुत स्मृति लग सकती है। जारी रखें?', 'यह फ़ाइल बड़ी है (%s)। सर्वरों के बीच कॉपी करने में अस्थायी डिस्क बफर उपयोग होगा। जारी रखें?', 'जब स्ट्रीमिंग उपलब्ध न हो (Safari), संभव होने पर OPFS डिस्क ब्रिज को प्राथमिकता दें।']
};
const commonKeys = ['Archive exceeds preview size limit (%s).', 'Archive is %s. Preview requires downloading the file (limit %s).', 'Ask before opening text files larger than this.', 'Caps apply when the browser must hold a file in memory. Streamed video/audio/images and native downloads are not limited here. Search has no size/folder cap — use Stop.', 'Confirm before copying large files between servers.', 'Cross-server blob fallback (MiB)', 'Cross-server warn (MiB)', 'Download blob fallback (MiB)', 'Editor max (MiB)', 'Editor soft warn (MiB)', 'File is too large to preview in the browser (%s).', 'Listing thumbs (MiB)', 'Max size when a full file must be buffered (text extract, archive entry). Streamed media ignores this.', 'Only when the browser cannot stream to disk (e.g. archive extract).', 'Preview / archive blob (MiB)', 'Refuse to open text files larger than this.', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.', 'Skip image thumbnails larger than this.', 'Size caps for preview, editor, transfers', 'This file is large (%s). Copying between servers may take a while. Continue?', 'This file is large (%s). Copying between servers may use a lot of memory. Continue?', 'This file is large (%s). Copying between servers will use a temporary disk buffer. Continue?', 'When streaming is unavailable (Safari). Prefer OPFS disk bridge when possible.'];
for (const [locale, values] of Object.entries(commonGaps)) Object.assign(translations[locale], Object.fromEntries(commonKeys.map((key, i) => [key, values[i]])));

// Small locale-specific lists below cover every remaining key in its todo file.
Object.assign(translations.pt, {
  Diff: 'Diferenças', Feedback: 'Comentários', Menu: 'Menu de opções',
  'File is too large to copy between servers in the browser (%s).': 'O ficheiro é demasiado grande para copiar entre servidores no navegador (%s).',
  'File is too large to download in the browser (%s).': 'O ficheiro é demasiado grande para transferir no navegador (%s).',
  'File is too large to drag out (%s) — use Download instead': 'O ficheiro é demasiado grande para arrastar para fora (%s) — utilize Transferir.',
  'File is too large to extract in the browser (%s).': 'O ficheiro é demasiado grande para extrair no navegador (%s).'
});
Object.assign(translations.hi, {
  'File is too large to copy between servers in the browser (%s).': 'ब्राउज़र में सर्वरों के बीच कॉपी करने के लिए फ़ाइल बहुत बड़ी है (%s)।',
  'File is too large to download in the browser (%s).': 'ब्राउज़र में डाउनलोड करने के लिए फ़ाइल बहुत बड़ी है (%s)।',
  'File is too large to drag out (%s) — use Download instead': 'फ़ाइल बाहर खींचने के लिए बहुत बड़ी है (%s) — इसके बजाय डाउनलोड का उपयोग करें।',
  'File is too large to extract in the browser (%s).': 'ब्राउज़र में निकालने के लिए फ़ाइल बहुत बड़ी है (%s)।'
});
Object.assign(translations.vi, Object.fromEntries(commonKeys.filter(key => !key.startsWith('Size caps') && !key.startsWith('This file')).map((key, i) => [key, [
  'Kho lưu trữ vượt quá giới hạn kích thước xem trước (%s).', 'Kho lưu trữ có kích thước %s. Xem trước yêu cầu tải tệp xuống (giới hạn %s).', 'Hỏi trước khi mở tệp văn bản lớn hơn mức này.', 'Giới hạn áp dụng khi trình duyệt phải giữ tệp trong bộ nhớ. Video/âm thanh/hình ảnh truyền phát và tải xuống gốc không bị giới hạn ở đây. Tìm kiếm không có giới hạn kích thước/thư mục — hãy dùng Dừng.', 'Xác nhận trước khi sao chép tệp lớn giữa các máy chủ.', 'Dự phòng blob giữa máy chủ (MiB)', 'Cảnh báo giữa máy chủ (MiB)', 'Dự phòng blob tải xuống (MiB)', 'Tối đa trình soạn thảo (MiB)', 'Cảnh báo nhẹ trình soạn thảo (MiB)', 'Tệp quá lớn để xem trước trong trình duyệt (%s).', 'Hình thu nhỏ danh sách (MiB)', 'Kích thước tối đa khi phải đệm toàn bộ tệp (trích xuất văn bản, mục lưu trữ). Nội dung đa phương tiện truyền phát bỏ qua giới hạn này.', 'Chỉ khi trình duyệt không thể truyền phát tới đĩa (ví dụ: giải nén kho lưu trữ).', 'Blob xem trước / kho lưu trữ (MiB)', 'Từ chối mở tệp văn bản lớn hơn mức này.', 'Máy chủ không hỗ trợ tải xuống một phần (HTTP Range). Đã hủy xem trước kho lưu trữ để tránh tải toàn bộ tệp.', 'Bỏ qua hình thu nhỏ lớn hơn mức này.', 'Khi không có truyền phát (Safari), hãy ưu tiên cầu nối đĩa OPFS nếu có thể.'
][i]])));
translations.vi.Menu = 'Trình đơn';

Object.assign(translations.es, {
  'Archive exceeds preview size limit (%s).': 'El archivo supera el límite de tamaño de vista previa (%s).', 'Archive is %s. Preview requires downloading the file (limit %s).': 'El archivo ocupa %s. La vista previa requiere descargar el archivo (límite %s).', Color: 'Color', 'File is too large to preview in the browser (%s).': 'El archivo es demasiado grande para previsualizarlo en el navegador (%s).', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': 'El servidor no admite descargas parciales (HTTP Range). Se canceló la vista previa del archivo para evitar descargarlo por completo.'
});
Object.assign(translations.ja, {
  'Archive exceeds preview size limit (%s).': 'アーカイブがプレビューのサイズ上限を超えています（%s）。', 'Archive is %s. Preview requires downloading the file (limit %s).': 'アーカイブのサイズは %s です。プレビューにはファイルのダウンロードが必要です（上限 %s）。', 'Ask before opening text files larger than this.': 'これより大きいテキストファイルを開く前に確認する。', 'Caps apply when the browser must hold a file in memory. Streamed video/audio/images and native downloads are not limited here. Search has no size/folder cap — use Stop.': '制限は、ブラウザーがファイルをメモリに保持する必要がある場合に適用されます。ストリーミングの動画・音声・画像とネイティブダウンロードには適用されません。検索にはサイズ・フォルダー数の上限はありません。停止を使用してください。', 'Confirm before copying large files between servers.': 'サーバー間で大きなファイルをコピーする前に確認する。', 'File is too large to preview in the browser (%s).': 'ファイルが大きすぎてブラウザーでプレビューできません（%s）。', 'Max size when a full file must be buffered (text extract, archive entry). Streamed media ignores this.': 'ファイル全体をバッファーする必要がある場合の最大サイズです（テキスト抽出、アーカイブエントリー）。ストリーミングメディアには適用されません。', 'Only when the browser cannot stream to disk (e.g. archive extract).': 'ブラウザーがディスクにストリーミングできない場合のみ（例：アーカイブの展開）。', 'Refuse to open text files larger than this.': 'これより大きいテキストファイルを開かない。', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': 'サーバーが部分ダウンロード（HTTP Range）をサポートしていません。ファイル全体のダウンロードを避けるため、アーカイブのプレビューを中止しました。', 'Skip image thumbnails larger than this.': 'これより大きい画像サムネイルをスキップする。', 'When streaming is unavailable (Safari). Prefer OPFS disk bridge when possible.': 'ストリーミングを利用できない場合（Safari）は、可能であれば OPFS ディスクブリッジを優先します。'
});
Object.assign(translations.ko, {
  'Archive exceeds preview size limit (%s).': '보관 파일이 미리보기 크기 제한을 초과합니다(%s).', 'Archive is %s. Preview requires downloading the file (limit %s).': '보관 파일 크기는 %s입니다. 미리보려면 파일을 다운로드해야 합니다(제한 %s).', 'Ask before opening text files larger than this.': '이보다 큰 텍스트 파일을 열기 전에 확인합니다.', 'Caps apply when the browser must hold a file in memory. Streamed video/audio/images and native downloads are not limited here. Search has no size/folder cap — use Stop.': '제한은 브라우저가 파일을 메모리에 보관해야 할 때 적용됩니다. 스트리밍 비디오/오디오/이미지와 기본 다운로드에는 적용되지 않습니다. 검색에는 크기/폴더 제한이 없습니다. 중지를 사용하세요.', 'Confirm before copying large files between servers.': '서버 간에 큰 파일을 복사하기 전에 확인합니다.', 'File is too large to preview in the browser (%s).': '파일이 너무 커서 브라우저에서 미리 볼 수 없습니다(%s).', 'Max size when a full file must be buffered (text extract, archive entry). Streamed media ignores this.': '전체 파일을 버퍼링해야 할 때의 최대 크기입니다(텍스트 추출, 보관 항목). 스트리밍 미디어에는 적용되지 않습니다.', 'Only when the browser cannot stream to disk (e.g. archive extract).': '브라우저가 디스크로 스트리밍할 수 없는 경우에만 사용합니다(예: 보관 파일 추출).', 'Refuse to open text files larger than this.': '이보다 큰 텍스트 파일 열기를 거부합니다.', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': '서버가 부분 다운로드(HTTP Range)를 지원하지 않습니다. 전체 파일 다운로드를 피하기 위해 보관 파일 미리보기를 취소했습니다.', 'Skip image thumbnails larger than this.': '이보다 큰 이미지 미리보기를 건너뜁니다.', 'When streaming is unavailable (Safari). Prefer OPFS disk bridge when possible.': '스트리밍을 사용할 수 없을 때(Safari)는 가능하면 OPFS 디스크 브리지를 사용합니다.'
});
Object.assign(translations.zh, {
  'Archive exceeds preview size limit (%s).': '存档超过预览大小限制（%s）。', 'Archive is %s. Preview requires downloading the file (limit %s).': '存档大小为 %s。预览需要下载文件（限制为 %s）。', 'File is too large to preview in the browser (%s).': '文件太大，无法在浏览器中预览（%s）。', 'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.': '服务器不支持部分下载（HTTP Range）。为避免下载整个文件，已取消存档预览。'
});

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));
const sameAsEn = (en, lang) => Object.keys(en).filter(key => lang[key] === en[key] && !intentionalEnglish.has(key));

const en = await readJson(join(langDir, 'en.json'));
await mkdir(patchDir, { recursive: true });
for (const locale of locales) {
  const langPath = join(langDir, `${locale}.json`);
  const todo = await readJson(join(todoDir, `${locale}.json`));
  const lang = await readJson(langPath);
  const patchPath = join(patchDir, `${locale}.json`);
  let patch = {};
  try { patch = await readJson(patchPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const before = sameAsEn(en, lang);
  const eligible = before.filter(key => Object.hasOwn(todo, key));
  const missing = eligible.filter(key => !intentionalEnglish.has(key) && !Object.hasOwn(translations[locale], key));
  if (missing.length) throw new Error(`${locale}: missing built-in translations for ${missing.join(', ')}`);
  let applied = 0;
  for (const key of eligible) {
    const value = translations[locale][key];
    if (value === undefined || intentionalEnglish.has(key)) continue;
    if (value.match(/%[sdn]/g)?.join() !== key.match(/%[sdn]/g)?.join()) throw new Error(`${locale}: placeholder mismatch for ${key}`);
    patch[key] = value;
    if (Object.hasOwn(lang, key)) { lang[key] = value; applied++; }
  }
  await writeFile(patchPath, `${JSON.stringify(sorted(patch), null, 2)}\n`);
  await writeFile(langPath, `${JSON.stringify(sorted(lang), null, 2)}\n`);
  console.log(`${locale}: same-as-en ${before.length} -> ${sameAsEn(en, lang).length}; applied ${applied}`);
}
