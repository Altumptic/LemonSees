// Повідомлення двигуна, яких немає серед рядків інтерфейсу (i18n.ts): помилки SSH, проксі, файлів та інтеграцій.
// Двигун пише їх українською, інтерфейс показує мовою користувача. {0}, {1}… це змінні частини: вони теж перекладаються, якщо це відоме повідомлення.
// test/engine-text.test.js читає server/*.js і падає, якщо нове повідомлення лишилося без перекладу.
import type { Lang } from "./settings";

type Row = [uk: string, en: string, pl: string, de: string, fr: string];

export const ENGINE_TEXT: Row[] = [
  // SSH і ключі хостів
  ["З'єднання закрито", "Connection closed", "Połączenie zamknięte", "Verbindung geschlossen", "Connexion fermée"],
  ["Ключ не прочитано: {0}", "The key could not be read: {0}", "Nie udało się odczytać klucza: {0}", "Der Schlüssel konnte nicht gelesen werden: {0}", "La clé n'a pas pu être lue : {0}"],
  ["Ключ хоста {0} позначено як відкликаний (@revoked) у {1}. Зʼєднання заблоковано.", "Host key {0} is marked as revoked (@revoked) in {1}. The connection was blocked.", "Klucz hosta {0} jest oznaczony jako odwołany (@revoked) w {1}. Połączenie zablokowano.", "Der Hostschlüssel {0} ist in {1} als widerrufen (@revoked) markiert. Die Verbindung wurde blockiert.", "La clé d'hôte {0} est marquée comme révoquée (@revoked) dans {1}. La connexion a été bloquée."],
  ["Ключ хоста змінився (очікувався {0}, отримано {1}). Можлива MITM-атака — зʼєднання заблоковано.", "The host key changed (expected {0}, got {1}). This may be a man-in-the-middle attack, so the connection was blocked.", "Klucz hosta się zmienił (oczekiwano {0}, otrzymano {1}). Możliwy atak MITM, połączenie zablokowano.", "Der Hostschlüssel hat sich geändert (erwartet {0}, erhalten {1}). Möglicher Man-in-the-Middle-Angriff, die Verbindung wurde blockiert.", "La clé d'hôte a changé (attendue {0}, reçue {1}). Attaque de l'homme du milieu possible : la connexion a été bloquée."],
  ["Ключ хоста {0} не збігається із записом у {1}. Можлива MITM-атака — зʼєднання заблоковано. Якщо ключ змінили навмисно, онови known_hosts (ssh-keygen -R) або вкажи очікуваний відбиток у налаштуваннях хоста.", "Host key {0} does not match the entry in {1}. This may be a man-in-the-middle attack, so the connection was blocked. If the key was changed on purpose, update known_hosts (ssh-keygen -R) or enter the expected fingerprint in the host settings.", "Klucz hosta {0} nie zgadza się z wpisem w {1}. Możliwy atak MITM, połączenie zablokowano. Jeśli klucz zmieniono celowo, zaktualizuj known_hosts (ssh-keygen -R) lub podaj oczekiwany odcisk w ustawieniach hosta.", "Der Hostschlüssel {0} stimmt nicht mit dem Eintrag in {1} überein. Möglicher Man-in-the-Middle-Angriff, die Verbindung wurde blockiert. Wurde der Schlüssel absichtlich geändert, aktualisiere known_hosts (ssh-keygen -R) oder gib den erwarteten Fingerabdruck in den Hosteinstellungen an.", "La clé d'hôte {0} ne correspond pas à l'entrée dans {1}. Attaque de l'homme du milieu possible : la connexion a été bloquée. Si la clé a été changée volontairement, mettez à jour known_hosts (ssh-keygen -R) ou indiquez l'empreinte attendue dans les réglages de l'hôte."],
  ["Відбиток ключа має вигляд SHA256: і 43 символи base64 (як показує ssh-keygen -lf)", "A key fingerprint is SHA256: followed by 43 base64 characters (as ssh-keygen -lf shows it)", "Odcisk klucza to SHA256: i 43 znaki base64 (tak jak pokazuje ssh-keygen -lf)", "Ein Schlüssel-Fingerabdruck besteht aus SHA256: und 43 Base64-Zeichen (wie ssh-keygen -lf ihn anzeigt)", "Une empreinte de clé est SHA256: suivi de 43 caractères base64 (comme l'affiche ssh-keygen -lf)"],
  ["Windows-хост не повернув даних", "The Windows host returned no data", "Host Windows nie zwrócił danych", "Der Windows-Host hat keine Daten geliefert", "L'hôte Windows n'a renvoyé aucune donnée"],
  ["Windows-хост не повернув даних: {0}", "The Windows host returned no data: {0}", "Host Windows nie zwrócił danych: {0}", "Der Windows-Host hat keine Daten geliefert: {0}", "L'hôte Windows n'a renvoyé aucune donnée : {0}"],
  // Проксі й Tor
  ["{0} — kill switch блокує пряме зʼєднання", "{0}. The kill switch blocks the direct connection", "{0}. Kill switch blokuje połączenie bezpośrednie", "{0}. Der Kill-Switch blockiert die direkte Verbindung", "{0}. Le kill switch bloque la connexion directe"],
  ["SOCKS5: {0}", "SOCKS5: {0}", "SOCKS5: {0}", "SOCKS5: {0}", "SOCKS5 : {0}"],
  ["неочікувана відповідь", "unexpected reply", "nieoczekiwana odpowiedź", "unerwartete Antwort", "réponse inattendue"],
  ["метод автентифікації не підтримується", "the authentication method is not supported", "metoda uwierzytelniania nie jest obsługiwana", "die Anmeldemethode wird nicht unterstützt", "la méthode d'authentification n'est pas prise en charge"],
  ["невірний логін/пароль проксі", "wrong proxy user name or password", "błędny login lub hasło proxy", "falscher Benutzername oder falsches Passwort für den Proxy", "identifiant ou mot de passe du proxy incorrect"],
  ["проксі відмовив (код {0})", "the proxy refused (code {0})", "proxy odmówiło (kod {0})", "der Proxy hat abgelehnt (Code {0})", "le proxy a refusé (code {0})"],
  ["HTTP-проксі: {0}", "HTTP proxy: {0}", "Proxy HTTP: {0}", "HTTP-Proxy: {0}", "Proxy HTTP : {0}"],
  ["HTTP-проксі: надто довга відповідь", "HTTP proxy: the reply is too long", "Proxy HTTP: zbyt długa odpowiedź", "HTTP-Proxy: die Antwort ist zu lang", "Proxy HTTP : réponse trop longue"],
  ["HTTP-проксі відмовив: {0}", "The HTTP proxy refused: {0}", "Proxy HTTP odmówiło: {0}", "Der HTTP-Proxy hat abgelehnt: {0}", "Le proxy HTTP a refusé : {0}"],
  ["GLINKO_SOCKS5 (LEMONSEES_SOCKS5) має вигляд host:port (наприклад tor:9050)", "GLINKO_SOCKS5 (LEMONSEES_SOCKS5) must be host:port (for example tor:9050)", "GLINKO_SOCKS5 (LEMONSEES_SOCKS5) ma postać host:port (na przykład tor:9050)", "GLINKO_SOCKS5 (LEMONSEES_SOCKS5) hat die Form host:port (zum Beispiel tor:9050)", "GLINKO_SOCKS5 (LEMONSEES_SOCKS5) doit être de la forme host:port (par exemple tor:9050)"],
  ["Не вказано адресу цілі", "No target address", "Nie podano adresu docelowego", "Keine Zieladresse angegeben", "Aucune adresse cible indiquée"],
  ["Імʼя цілі задовге для SOCKS5 (понад 255 байт)", "The target name is too long for SOCKS5 (over 255 bytes)", "Nazwa celu jest za długa dla SOCKS5 (ponad 255 bajtów)", "Der Zielname ist zu lang für SOCKS5 (über 255 Byte)", "Le nom de la cible est trop long pour SOCKS5 (plus de 255 octets)"],
  ["Недопустиме імʼя або адреса цілі", "The target name or address is not allowed", "Niedozwolona nazwa lub adres celu", "Unzulässiger Zielname oder unzulässige Zieladresse", "Nom ou adresse cible non autorisé"],
  ["Недопустимий порт цілі", "The target port is not allowed", "Niedozwolony port docelowy", "Unzulässiger Zielport", "Port cible non autorisé"],
  ["Недопустима IPv6-адреса", "Invalid IPv6 address", "Nieprawidłowy adres IPv6", "Ungültige IPv6-Adresse", "Adresse IPv6 non valide"],
  ["Логін або пароль проксі задовгі (понад 255 байт)", "The proxy user name or password is too long (over 255 bytes)", "Login lub hasło proxy są za długie (ponad 255 bajtów)", "Benutzername oder Passwort des Proxys ist zu lang (über 255 Byte)", "L'identifiant ou le mot de passe du proxy est trop long (plus de 255 octets)"],
  // Інтеграції
  ["{0}: некоректний URL", "{0}: invalid URL", "{0}: nieprawidłowy URL", "{0}: ungültige URL", "{0} : URL non valide"],
  ["{0}: дозволено лише http(s)", "{0}: only http(s) is allowed", "{0}: dozwolone tylko http(s)", "{0}: nur http(s) ist erlaubt", "{0} : seul http(s) est autorisé"],
  ["{0}: не вказуй логін/пароль у URL — є окремі поля", "{0}: do not put a user name or password in the URL, there are separate fields", "{0}: nie podawaj loginu ani hasła w URL, są osobne pola", "{0}: keinen Benutzernamen und kein Passwort in die URL schreiben, dafür gibt es eigene Felder", "{0} : n'indiquez pas d'identifiant ni de mot de passe dans l'URL, il existe des champs séparés"],
  ["url: вкажи повний URL теми, напр. https://ntfy.example.com/lemonsees", "url: enter the full topic URL, for example https://ntfy.example.com/lemonsees", "url: podaj pełny URL tematu, np. https://ntfy.example.com/lemonsees", "url: gib die vollständige URL des Themas an, z. B. https://ntfy.example.com/lemonsees", "url : indiquez l'URL complète du sujet, par exemple https://ntfy.example.com/lemonsees"],
  ["url: без параметрів запиту", "url: no query parameters", "url: bez parametrów zapytania", "url: ohne Abfrageparameter", "url : sans paramètres de requête"],
  ["roomId: потрібен ID кімнати виду !abc:server (не аліас #…)", "roomId: a room ID such as !abc:server is needed (not an alias #…)", "roomId: potrzebny jest identyfikator pokoju w postaci !abc:server (nie alias #…)", "roomId: eine Raum-ID der Form !abc:server ist nötig (kein Alias #…)", "roomId : un identifiant de salon du type !abc:server est requis (pas un alias #…)"],
  ["Відповідь завелика (> {0} байт)", "The reply is too large (over {0} bytes)", "Odpowiedź jest za duża (ponad {0} bajtów)", "Die Antwort ist zu groß (über {0} Byte)", "La réponse est trop volumineuse (plus de {0} octets)"],
  ["HTTP {0}: перенаправлення заборонено", "HTTP {0}: redirects are not allowed", "HTTP {0}: przekierowania są niedozwolone", "HTTP {0}: Weiterleitungen sind nicht erlaubt", "HTTP {0} : les redirections ne sont pas autorisées"],
  ["Відповідь не є коректним JSON", "The reply is not valid JSON", "Odpowiedź nie jest poprawnym JSON", "Die Antwort ist kein gültiges JSON", "La réponse n'est pas un JSON valide"],
  ["Таймаут запиту", "The request timed out", "Przekroczono czas żądania", "Zeitüberschreitung der Anfrage", "La requête a expiré"],
  ["UDP syslog не можна провести через проксі/Tor: обери TCP або TLS", "UDP syslog cannot go through a proxy or Tor: choose TCP or TLS", "Syslog UDP nie może przejść przez proxy ani Tor: wybierz TCP lub TLS", "UDP-Syslog kann nicht über einen Proxy oder Tor laufen: wähle TCP oder TLS", "Le syslog UDP ne peut pas passer par un proxy ou Tor : choisissez TCP ou TLS"],
  ["ntfy: у URL немає теми", "ntfy: the URL has no topic", "ntfy: w URL brakuje tematu", "ntfy: in der URL fehlt das Thema", "ntfy : l'URL ne contient pas de sujet"],
  ["Matrix: потрібен access token", "Matrix: an access token is needed", "Matrix: potrzebny jest access token", "Matrix: ein Access-Token ist nötig", "Matrix : un access token est requis"],
  ["Matrix: потрібен ID кімнати (!abc:server)", "Matrix: a room ID is needed (!abc:server)", "Matrix: potrzebny jest identyfikator pokoju (!abc:server)", "Matrix: eine Raum-ID ist nötig (!abc:server)", "Matrix : un identifiant de salon est requis (!abc:server)"],
  ["Wazuh: не задано ні API менеджера, ні індексера", "Wazuh: neither the manager API nor the indexer is set", "Wazuh: nie ustawiono ani API menedżera, ani indeksera", "Wazuh: weder die Manager-API noch der Indexer ist angegeben", "Wazuh : ni l'API du gestionnaire ni l'indexeur ne sont indiqués"],
  ["Wazuh API: потрібні користувач і пароль", "Wazuh API: a user name and password are needed", "Wazuh API: potrzebne są użytkownik i hasło", "Wazuh API: Benutzername und Passwort sind nötig", "Wazuh API : un identifiant et un mot de passe sont requis"],
  ["Wazuh API: у відповіді автентифікації немає токена", "Wazuh API: the login reply has no token", "Wazuh API: w odpowiedzi uwierzytelniania brakuje tokena", "Wazuh API: die Anmeldeantwort enthält kein Token", "Wazuh API : la réponse d'authentification ne contient pas de jeton"],
  ["Wazuh API: неочікувана відповідь /agents", "Wazuh API: unexpected /agents reply", "Wazuh API: nieoczekiwana odpowiedź /agents", "Wazuh API: unerwartete Antwort auf /agents", "Wazuh API : réponse /agents inattendue"],
  ["Wazuh indexer: потрібні користувач і пароль", "Wazuh indexer: a user name and password are needed", "Wazuh indexer: potrzebne są użytkownik i hasło", "Wazuh indexer: Benutzername und Passwort sind nötig", "Wazuh indexer : un identifiant et un mot de passe sont requis"],
  ["Wazuh indexer: неочікувана відповідь _search", "Wazuh indexer: unexpected _search reply", "Wazuh indexer: nieoczekiwana odpowiedź _search", "Wazuh indexer: unerwartete Antwort auf _search", "Wazuh indexer : réponse _search inattendue"],
  // Правила, гігієна, бази даних
  ["Шаблон не підтримується рушієм (лінійні регулярні вирази): {0}", "The engine does not support this pattern (linear-time regular expressions): {0}", "Silnik nie obsługuje tego wzorca (wyrażenia regularne o czasie liniowym): {0}", "Die Engine unterstützt dieses Muster nicht (reguläre Ausdrücke mit linearer Laufzeit): {0}", "Le moteur ne prend pas en charge ce motif (expressions régulières en temps linéaire) : {0}"],
  ["Немає такого набору правил", "There is no such rule set", "Nie ma takiego zestawu reguł", "Dieses Regelpaket gibt es nicht", "Ce jeu de règles n'existe pas"],
  ["Файл завеликий (максимум 512 КБ)", "The file is too large (512 KB at most)", "Plik jest za duży (maksimum 512 KB)", "Die Datei ist zu groß (höchstens 512 KB)", "Le fichier est trop volumineux (512 Ko au maximum)"],
  ["Файл не є коректним YAML: {0}", "The file is not valid YAML: {0}", "Plik nie jest poprawnym YAML: {0}", "Die Datei ist kein gültiges YAML: {0}", "Le fichier n'est pas un YAML valide : {0}"],
  ["Файл створено новішою версією Glinko: онови програму", "The file was made by a newer version of Glinko: update the program", "Plik utworzono w nowszej wersji Glinko: zaktualizuj program", "Die Datei stammt aus einer neueren Version von Glinko: aktualisiere das Programm", "Le fichier a été créé par une version plus récente de Glinko : mettez le programme à jour"],
  ["Це не набір правил Glinko і не правило Sigma", "This is neither a Glinko rule set nor a Sigma rule", "To nie jest zestaw reguł Glinko ani reguła Sigma", "Das ist weder ein Glinko-Regelpaket noch eine Sigma-Regel", "Ce n'est ni un jeu de règles Glinko ni une règle Sigma"],
  ["У файлі немає правил", "The file has no rules", "Plik nie zawiera reguł", "Die Datei enthält keine Regeln", "Le fichier ne contient aucune règle"],
  ["Очікується поле expected (масив ключів)", "The field expected (an array of keys) is missing", "Oczekiwane jest pole expected (tablica kluczy)", "Das Feld expected (ein Array von Schlüsseln) fehlt", "Le champ expected (un tableau de clés) est attendu"],
  ["Файл завеликий (максимум 1 МБ)", "The file is too large (1 MB at most)", "Plik jest za duży (maksimum 1 MB)", "Die Datei ist zu groß (höchstens 1 MB)", "Le fichier est trop volumineux (1 Mo au maximum)"],
  ["Забагато ключів (максимум {0})", "Too many keys ({0} at most)", "Za dużo kluczy (maksimum {0})", "Zu viele Schlüssel (höchstens {0})", "Trop de clés ({0} au maximum)"],
  ["Запис {0}: відбиток має вигляд SHA256:… (43 символи base64)", "Entry {0}: a fingerprint looks like SHA256:… (43 base64 characters)", "Wpis {0}: odcisk ma postać SHA256:… (43 znaki base64)", "Eintrag {0}: ein Fingerabdruck hat die Form SHA256:… (43 Base64-Zeichen)", "Entrée {0} : une empreinte a la forme SHA256:… (43 caractères base64)"],
  ["Запис {0}: відбиток повторюється", "Entry {0}: the fingerprint is repeated", "Wpis {0}: odcisk się powtarza", "Eintrag {0}: der Fingerabdruck kommt doppelt vor", "Entrée {0} : l'empreinte est en double"],
  ["Це приватний ключ. Вибери відкритий ключ (.pub) або список відбитків", "This is a private key. Choose a public key (.pub) or a list of fingerprints", "To jest klucz prywatny. Wybierz klucz publiczny (.pub) lub listę odcisków", "Das ist ein privater Schlüssel. Wähle einen öffentlichen Schlüssel (.pub) oder eine Liste von Fingerabdrücken", "C'est une clé privée. Choisissez une clé publique (.pub) ou une liste d'empreintes"],
  ["Файл не є коректним JSON", "The file is not valid JSON", "Plik nie jest poprawnym JSON", "Die Datei ist kein gültiges JSON", "Le fichier n'est pas un JSON valide"],
  ["У JSON немає списку ключів", "The JSON has no list of keys", "JSON nie zawiera listy kluczy", "Das JSON enthält keine Schlüsselliste", "Le JSON ne contient pas de liste de clés"],
  ["У файлі немає жодного ключа. Підходять: відкриті ключі (.pub, authorized_keys), CSV (fingerprint,owner,purpose) або JSON", "The file has no keys. Accepted: public keys (.pub, authorized_keys), CSV (fingerprint,owner,purpose) or JSON", "Plik nie zawiera żadnego klucza. Obsługiwane: klucze publiczne (.pub, authorized_keys), CSV (fingerprint,owner,purpose) lub JSON", "Die Datei enthält keinen Schlüssel. Möglich sind: öffentliche Schlüssel (.pub, authorized_keys), CSV (fingerprint,owner,purpose) oder JSON", "Le fichier ne contient aucune clé. Formats acceptés : clés publiques (.pub, authorized_keys), CSV (fingerprint,owner,purpose) ou JSON"],
  ["Невідомий тип БД: {0}", "Unknown database type: {0}", "Nieznany typ bazy danych: {0}", "Unbekannter Datenbanktyp: {0}", "Type de base de données inconnu : {0}"],
  ["Хмарна БД: під'єднання через SSH недоступне (потрібні ключі API).", "Cloud database: it cannot be reached over SSH (API keys are needed).", "Baza w chmurze: połączenie przez SSH jest niedostępne (potrzebne są klucze API).", "Cloud-Datenbank: über SSH nicht erreichbar (API-Schlüssel nötig).", "Base de données cloud : inaccessible par SSH (des clés d'API sont nécessaires)."],
  ["Оператор {0} заборонено", "The operator {0} is not allowed", "Operator {0} jest niedozwolony", "Der Operator {0} ist nicht erlaubt", "L'opérateur {0} n'est pas autorisé"],
  // Файли й дані
  ["Не вдалося прочитати {0}: {1}. Дані не змінено.", "Could not read {0}: {1}. No data was changed.", "Nie udało się odczytać {0}: {1}. Danych nie zmieniono.", "{0} konnte nicht gelesen werden: {1}. Es wurden keine Daten geändert.", "Impossible de lire {0} : {1}. Aucune donnée n'a été modifiée."],
  ["Не вдалося прочитати {0}.bak: {1}", "Could not read {0}.bak: {1}", "Nie udało się odczytać {0}.bak: {1}", "{0}.bak konnte nicht gelesen werden: {1}", "Impossible de lire {0}.bak : {1}"],
  ["Потрібне підтвердження: {0}", "Confirmation needed: {0}", "Wymagane potwierdzenie: {0}", "Bestätigung nötig: {0}", "Confirmation requise : {0}"],
];

const COL: Partial<Record<Lang, number>> = { uk: 0, pl: 2, de: 3, fr: 4 }; // решта мов (ru, zh) частково перекладені й показують англійську
const EXACT = new Map(ENGINE_TEXT.map((r) => [r[0], r]));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Довші шаблони перевіряються першими: «HTTP {0}: перенаправлення заборонено» раніше за «{0}: …»
const PATTERNS = ENGINE_TEXT.filter((r) => r[0].includes("{0}"))
  .sort((a, b) => b[0].length - a[0].length)
  .map((r) => ({ row: r, re: new RegExp("^" + r[0].split(/\{\d\}/).map(escape).join("([^]{0,2000}?)") + "$") }));

/** Переклад повідомлення двигуна або null, якщо воно невідоме. sub перекладає змінну частину. */
export function engineText(s: string, lang: Lang, sub: (s: string) => string): string | null {
  const col = COL[lang] ?? 1;
  const hit = EXACT.get(s);
  if (hit) return hit[col];
  if (s.length > 4000) return null;
  for (const { row, re } of PATTERNS) {
    const m = re.exec(s);
    if (m) return row[col].replace(/\{(\d)\}/g, (_, i) => sub(m[Number(i) + 1]));
  }
  return null;
}
