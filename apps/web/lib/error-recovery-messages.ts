// Recovery must still be readable when the translation service or provider fails.
// Normal pages prefer the configured catalog; these are the emergency fallbacks.
const english = {
  "We couldn't load this page": "We couldn't load this page",
  "Try again in a moment. If the problem continues, reload the page.": "Try again in a moment. If the problem continues, reload the page.",
  "Try again": "Try again", "Trying again…": "Trying again…", "Reload page": "Reload page",
  "Return to dashboard": "Return to dashboard", "Need help?": "Need help?",
  "If this keeps happening, share this reference with Fourth Piramida support.": "If this keeps happening, share this reference with Fourth Piramida support.",
  "Support reference": "Support reference", "Copy reference": "Copy reference", "Reference copied": "Reference copied",
  "Copy didn't work. Select the reference and copy it manually.": "Copy didn't work. Select the reference and copy it manually.",
  "Tell support which page you were opening and what happened.": "Tell support which page you were opening and what happened.",
};
type RecoveryMessage = keyof typeof english;
export const recoverySources = Object.keys(english) as RecoveryMessage[];
const messages: Record<string, Record<RecoveryMessage, string>> = {
  en: english,
  ar: {
    "We couldn't load this page": "تعذّر تحميل هذه الصفحة",
    "Try again in a moment. If the problem continues, reload the page.": "حاول مرة أخرى بعد قليل. إذا استمرت المشكلة، أعد تحميل الصفحة.",
    "Try again": "حاول مرة أخرى", "Trying again…": "جارٍ إعادة المحاولة…", "Reload page": "إعادة تحميل الصفحة",
    "Return to dashboard": "العودة إلى لوحة التحكم", "Need help?": "هل تحتاج إلى مساعدة؟",
    "If this keeps happening, share this reference with Fourth Piramida support.": "إذا استمرت المشكلة، أرسل هذا الرقم المرجعي إلى دعم Fourth Piramida.",
    "Support reference": "الرقم المرجعي للدعم", "Copy reference": "نسخ الرقم المرجعي", "Reference copied": "تم نسخ الرقم المرجعي",
    "Copy didn't work. Select the reference and copy it manually.": "تعذّر النسخ. حدّد الرقم المرجعي وانسخه يدويًا.",
    "Tell support which page you were opening and what happened.": "أخبر الدعم بالصفحة التي كنت تحاول فتحها وما حدث.",
  },
  de: {
    "We couldn't load this page": "Diese Seite konnte nicht geladen werden",
    "Try again in a moment. If the problem continues, reload the page.": "Versuchen Sie es gleich noch einmal. Wenn das Problem weiterhin besteht, laden Sie die Seite neu.",
    "Try again": "Erneut versuchen", "Trying again…": "Erneuter Versuch…", "Reload page": "Seite neu laden",
    "Return to dashboard": "Zur Übersicht", "Need help?": "Brauchen Sie Hilfe?",
    "If this keeps happening, share this reference with Fourth Piramida support.": "Wenn das Problem weiterhin besteht, geben Sie diese Referenz an den Support von Fourth Piramida weiter.",
    "Support reference": "Support-Referenz", "Copy reference": "Referenz kopieren", "Reference copied": "Referenz kopiert",
    "Copy didn't work. Select the reference and copy it manually.": "Kopieren fehlgeschlagen. Markieren und kopieren Sie die Referenz manuell.",
    "Tell support which page you were opening and what happened.": "Teilen Sie dem Support mit, welche Seite Sie öffnen wollten und was passiert ist.",
  },
  pl: {
    "We couldn't load this page": "Nie udało się wczytać tej strony",
    "Try again in a moment. If the problem continues, reload the page.": "Spróbuj ponownie za chwilę. Jeśli problem się powtarza, odśwież stronę.",
    "Try again": "Spróbuj ponownie", "Trying again…": "Ponawianie próby…", "Reload page": "Odśwież stronę",
    "Return to dashboard": "Wróć do panelu", "Need help?": "Potrzebujesz pomocy?",
    "If this keeps happening, share this reference with Fourth Piramida support.": "Jeśli problem się powtarza, przekaż ten numer referencyjny pomocy technicznej Fourth Piramida.",
    "Support reference": "Numer referencyjny", "Copy reference": "Kopiuj numer", "Reference copied": "Numer skopiowany",
    "Copy didn't work. Select the reference and copy it manually.": "Kopiowanie nie powiodło się. Zaznacz numer i skopiuj go ręcznie.",
    "Tell support which page you were opening and what happened.": "Powiedz pomocy technicznej, którą stronę próbowano otworzyć i co się stało.",
  },
};
export function recoveryTranslator(locale: string, translate?: (source: string) => string) {
  const fallback = messages[locale.split("-")[0]!] ?? english;
  return (source: string) => {
    const translated = translate?.(source);
    return translated && translated !== source ? translated : fallback[source as RecoveryMessage] ?? source;
  };
}
