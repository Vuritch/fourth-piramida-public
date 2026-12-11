// Fallbacks for the enabled auth plugin. Saved Admin translations take precedence.
const rows: readonly (readonly [string, string, string, string])[] = [
  ["OTP not enabled", "رمز التحقق لم يُفعّل", "Einmalcodes sind nicht aktiviert", "Kody jednorazowe nie są włączone"],
  ["OTP is not available", "رمز التحقق غير متاح", "Einmalcode ist nicht verfügbar", "Kod jednorazowy jest niedostępny"],
  ["OTP has expired", "انتهت صلاحية رمز التحقق", "Der Einmalcode ist abgelaufen", "Kod jednorazowy wygasł"],
  ["TOTP not enabled", "التحقق بتطبيق المصادقة لم يُفعّل", "Die Authenticator-App ist nicht aktiviert", "Uwierzytelnianie aplikacją nie jest włączone"],
  ["TOTP is already enabled", "التحقق بتطبيق المصادقة مفعّل بالفعل", "Die Authenticator-App ist bereits aktiviert", "Uwierzytelnianie aplikacją jest już włączone"],
  ["TOTP is not available", "التحقق بتطبيق المصادقة غير متاح", "Die Authenticator-App ist nicht verfügbar", "Uwierzytelnianie aplikacją jest niedostępne"],
  ["Two factor isn't enabled", "المصادقة الثنائية غير مفعّلة", "Die Zwei-Faktor-Authentifizierung ist nicht aktiviert", "Uwierzytelnianie dwuskładnikowe nie jest włączone"],
  ["Backup codes aren't enabled", "رموز الاسترداد غير مفعّلة", "Wiederherstellungscodes sind nicht aktiviert", "Kody odzyskiwania nie są włączone"],
  ["Invalid backup code", "رمز الاسترداد غير صحيح", "Ungültiger Wiederherstellungscode", "Nieprawidłowy kod odzyskiwania"],
  ["Invalid code", "رمز التحقق غير صحيح", "Ungültiger Code", "Nieprawidłowy kod"],
  ["Too many attempts. Please request a new code.", "محاولات كثيرة. يُرجى طلب رمز جديد.", "Zu viele Versuche. Bitte fordern Sie einen neuen Code an.", "Zbyt wiele prób. Poproś o nowy kod."],
  ["Too many failed verification attempts. Your account is temporarily locked. Please try again later.", "محاولات تحقق فاشلة كثيرة. حسابك مقفل مؤقتًا. يُرجى المحاولة لاحقًا.", "Zu viele fehlgeschlagene Bestätigungsversuche. Ihr Konto ist vorübergehend gesperrt. Bitte versuchen Sie es später erneut.", "Zbyt wiele nieudanych prób weryfikacji. Twoje konto jest tymczasowo zablokowane. Spróbuj ponownie później."],
  ["Invalid two factor cookie", "انتهت صلاحية جلسة التحقق أو أنها غير صالحة. سجّل الدخول مجددًا.", "Die Bestätigungssitzung ist ungültig. Bitte melden Sie sich erneut an.", "Sesja weryfikacji jest nieprawidłowa. Zaloguj się ponownie."],
  ["Too many requests. Please try again later.", "طلبات كثيرة جدًا. يُرجى المحاولة مرة أخرى لاحقًا.", "Zu viele Anfragen. Bitte versuchen Sie es später erneut.", "Zbyt wiele żądań. Spróbuj ponownie później."],
  ["The code could not be verified.", "تعذر التحقق من الرمز.", "Der Code konnte nicht überprüft werden.", "Nie udało się zweryfikować kodu."],
];
export function authErrorDefaults(locale: string): Record<string, string> {
  const column = ({ ar: 1, de: 2, pl: 3 } as Record<string, number>)[locale.split("-")[0]!];
  return column ? Object.fromEntries(rows.map(row => [row[0], row[column]!])) : {};
}
