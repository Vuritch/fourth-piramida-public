import { createUiTranslator, uiMessageId } from "@fourth-piramida/localization";

export type DocumentLocale = Readonly<{ locale: string; direction: string; messages: Readonly<Record<string, string>>; labelMessages?: Readonly<Record<string, string>>; templates?: readonly { source: string; translation: string }[] }>;
export type VoucherDocument = Readonly<{
  reference: string; version: number; generatedAt: Date; title: string; status: "CONFIRMED" | "CANCELLED" | "NO_SHOW" | "COMPLETED";
  serviceDate: Date; startTime: string | null; timeZone: string; guestName: string;
  adults: number; children: number; infants: number; hotel: string | null; roomNumber?: string | null | undefined;
  pickupTime: string | null; pickupArranged?: boolean | undefined; pickupAssignedAt?: Date | null | undefined;
  pickupNeedsReconfirmation?: boolean | undefined;
  pickupNote?: string | null | undefined;
  location: string | null; instructions: string | null; extras: readonly string[]; agency: string; agencyPhone: string | null;
  passengers?: readonly { name: string; ageGroup?: string | undefined }[] | undefined;
  qrSvg?: string | null | undefined;
}>;
export type StatementLine = Readonly<{
  date: Date;
  reference: string | null;
  description: string;
  amount: string;
  serviceDate?: string | null | undefined;
  tourTitle?: string | null | undefined;
  leadGuestName?: string | null | undefined;
  partySize?: string | null | undefined;
  category?: string | null | undefined;
  hotel?: string | null | undefined;
  room?: string | null | undefined;
  paxCount?: string | null | undefined;
  paxBreakdown?: string | null | undefined;
  tourCost?: string | null | undefined;
  extraCost?: string | null | undefined;
  extraLabel?: string | null | undefined;
  collections?: string | null | undefined;
  collectionMovement?: string | null | undefined;
  netMovement?: string | null | undefined;
  notes?: string | null | undefined;
  badgeLabel?: string | null | undefined;
  isCancellation?: boolean | undefined;
  isWalletTransfer?: boolean | undefined; cancelledPaxBreakdown?: string | null | undefined; cancellationFee?: string | null | undefined;
  cancelledEntitlementAmount?: string | null | undefined; cancellationFeeStatus?: string | null | undefined; hasZeroFee?: boolean | undefined;
}>;
export type StatementWalletTransferItem = Readonly<{
  date: Date;
  serviceDate?: string | null | undefined;
  reference?: string | null | undefined;
  description: string;
  hotel?: string | null | undefined;
  room?: string | null | undefined;
  amount: string;
}>;
export type StatementDocument = Readonly<{
  reference: string; generatedAt: Date; agency: string; currency: string; status: string;
  periodStart: Date; periodEnd: Date; opening: string; closing: string;
  contextMode?: "FROZEN_AT_PREPARATION" | "LIVE_HISTORICAL_CONTEXT" | string;
  companyDetails?: Readonly<{
    legalName: string; displayName?: string | null; contactName?: string | null;
    contactEmail?: string | null; contactPhone?: string | null; country?: string | null;
    city?: string | null; businessType?: string | null; partnerId?: string | null;
  }> | null;
  bankDetails?: Readonly<{ beneficiary?: string | null; bankName?: string | null; accountNumber?: string | null; iban?: string | null; swiftBic?: string | null; transferMemo?: string | null; methods?: readonly { name: string; details: Record<string, string> }[] }> | null;
  platformDetails?: Readonly<{ legalName: string; taxNumber?: string | null; commercialReg?: string | null; headquarters: string; settlementDesk: string }> | null;
  lines: readonly StatementLine[];
  walletTransfers?: Readonly<{
    totalAmount: string;
    itemCount: number;
    items: readonly StatementWalletTransferItem[];
  }> | undefined;
  totalDebits?: string | undefined;
  totalCredits?: string | undefined;
  correction: { originalClosing: string; closing: string; reason: string; date: Date } | null;
}>;

// Stock document labels cover new copy before administrators publish their own translations.
const polish = {
  "Total debits": "Suma obciążeń", "Total credits": "Suma uznań",
  "Cancellation Fee": "Opłata za anulowanie",
  "Partial Cancel": "Częściowo anulowane",
  "Cancelled Credit": "Uznanie za anulowanie",
  "Cancel Fee": "Opłata za anulowanie",
  "Transferred to Wallet": "Przekazano do portfela",
  "Total Activity Subtotal": "Suma operacji",
  "Standard policy fee": "Standardowa opłata wg zasad",
  "No verified receiving bank is configured. Contact Admin before transferring money.": "Nie skonfigurowano zweryfikowanego rachunku odbiorcy. Przed przelewem skontaktuj się z administratorem.",
  "Open Finance to view current payment instructions.": "Otwórz Finanse, aby sprawdzić aktualne instrukcje płatności.",
  "Include the statement reference with your bank transfer.": "Podaj numer zestawienia w tytule przelewu.",
  "Open Finance to review this credit.": "Otwórz Finanse, aby sprawdzić to uznanie.",
  "years": "lat",
  "Booking voucher": "Voucher rezerwacji", "Booking reference": "Numer rezerwacji", "Show this voucher to your pickup or admission staff.": "Pokaż ten voucher pracownikowi odpowiedzialnemu za odbiór lub wstęp.",
  "Confirmed": "Potwierdzona", "Cancelled": "Anulowana", "No show": "Nieobecność", "Completed": "Zakończona",
  "This booking is cancelled. This voucher is not valid for admission.": "Ta rezerwacja została anulowana. Voucher nie uprawnia do wstępu.",
  "This booking was marked as no show. Contact your agency before travelling.": "Dla tej rezerwacji odnotowano nieobecność. Przed podróżą skontaktuj się ze swoim biurem podróży.",
  "This trip is completed. This document is a booking record.": "Ta wycieczka została zakończona. Dokument stanowi zapis rezerwacji.",
  "When": "Termin", "Where": "Miejsce", "Guests": "Uczestnicy", "Tour Time Slot": "Przedział czasowy wycieczki", "Pickup": "Odbiór", "Pickup time": "Godzina odbioru", "Tour location": "Miejsce wycieczki",
  "Your agency will confirm the pickup time. The Tour Time Slot is not the pickup time.": "Biuro podróży potwierdzi godzinę odbioru. Przedział czasowy wycieczki nie jest godziną odbioru.",
  "Contact your agency to confirm hotel pickup details.": "Skontaktuj się ze swoim biurem podróży, aby potwierdzić szczegóły odbioru z hotelu.",
  "Adults": "Dorośli", "Children": "Dzieci", "Infants": "Niemowlęta", "Selected extras": "Wybrane dodatki", "Before you go": "Przed przedziałem czasowym wycieczki", "Booked through": "Rezerwacja przez",
  "Keep this PDF on your phone. It can be opened without signing in.": "Zapisz ten PDF na telefonie. Możesz go otworzyć bez logowania.",
  "This voucher is not a payment receipt.": "Ten voucher nie jest potwierdzeniem płatności.", "Download the latest voucher if your booking or pickup details change.": "Jeśli zmienią się dane rezerwacji lub odbioru, pobierz aktualny voucher.",
  "Generated": "Wygenerowano", "Version": "Wersja", "Partner statement": "Zestawienie rozliczeń partnera", "Private financial document for your agency.": "Poufny dokument finansowy Twojego biura podróży.",
  "Statement reference": "Numer zestawienia", "Period": "Okres", "Opening balance": "Saldo początkowe", "Closing balance": "Saldo końcowe", "Date": "Data", "Reference": "Numer referencyjny", "Description": "Opis", "Amount": "Kwota",
  "Draft": "Wersja robocza", "Awaiting review": "Oczekuje na weryfikację", "Disputed": "Zakwestionowane", "Resolved": "Wyjaśnione", "Closed": "Zamknięte", "Voided": "Unieważnione",
  "Draft — not issued": "Wersja robocza - niewystawiona", "Audited correction": "Udokumentowana korekta", "Originally issued closing balance": "Pierwotnie wystawione saldo końcowe", "Corrected closing balance": "Skorygowane saldo końcowe",
  "Statement values are saved snapshots. Later bookings and rate changes are not included.": "Kwoty w zestawieniu pochodzą z zapisanych danych. Późniejsze rezerwacje i zmiany stawek nie są uwzględnione.",
  "Positive balance: your agency owes Fourth Piramida. Negative balance: Fourth Piramida owes your agency.": "Saldo dodatnie: Twoje biuro podróży ma zobowiązanie wobec Fourth Piramida. Saldo ujemne: Fourth Piramida ma zobowiązanie wobec Twojego biura podróży.",
  "No transactions in this period.": "Brak transakcji w tym okresie.",
  "Local time in Egypt": "Czas lokalny w Egipcie", "Hotel pickup details pending": "Szczegóły odbioru z hotelu do potwierdzenia",
  "Scan to verify": "Zeskanuj, aby zweryfikować", "Official Pass": "Oficjalna przepustka",
  "Journey Timeline": "Harmonogram podróży", "Meeting & Pickup": "Zbiórka i odbiór",
  "Check-in (15m prior)": "Odprawa (15 min wcześniej)", "Tour Experience": "Realizacja wycieczki",
  "Show this pass to your guide or pickup driver.": "Pokaż tę przepustkę przewodnikowi lub kierowcy.",
  "Pickup Arranged": "Odbiór potwierdzony", "Scheduled pickup": "Zaplanowany odbiór",
  "Room": "Pokój", "Driver & meeting notes": "Wskazówki dla kierowcy i zbiórka",
  "Statement of Account": "Wyciąg z konta",
  "Partner Account Details": "Dane konta partnera",
  "Statement Overview": "Podsumowanie zestawienia",
  "Attention:": "Do rąk:",
  "Period:": "Okres:",
  "Generated:": "Wygenerowano:",
  "Currency:": "Waluta:",
  "Settlement:": "Rozliczenie:",
  "Tour Charges": "Należności za wycieczki",
  "Guest Collections": "Wpłaty gości",
  "Tour & Service Details": "Szczegóły wycieczki i usługi",
  "Category": "Kategoria",
  "Bank Remittance & Payment Instructions": "Instrukcje płatności i przelewu bankowego",
  "Beneficiary": "Odbiorca",
  "Bank": "Bank",
  "SWIFT / BIC": "SWIFT / BIC",
  "Finance Desk": "Dział finansowy",
  "Corporate Office": "Siedziba główna",
  "IBAN": "IBAN",
  "Account Number": "Numer konta",
  "Mandatory Wire Memo": "Wymagany tytuł przelewu",
  "Amount Due to Fourth Piramida:": "Kwota do zapłaty na rzecz Fourth Piramida:",
  "Credit Balance in Agency Favor:": "Saldo dodatnie na korzyść biura:",
  "Account Fully Settled · No outstanding payment required": "Konto w pełni rozliczone · Brak wymaganych płatności",
  "Available for tour bookings or wallet withdrawal": "Dostępne na rezerwacje wycieczek lub wypłatę z portfela",
  "Service Date:": "Data usługi:",
  "Lead Guest:": "Główny gość:",
  "Booking Charge": "Opłata za rezerwację",
  "Guest Collection": "Wpłata gościa",
  "Direct Wire Payment": "Płatność przelewem",
  "Ledger Adjustment": "Korekta księgowa",
  "Cancellation Charge": "Opłata za anulowanie",
  "Excursion / Tour": "Wycieczka / Atrakcja",
  "Hotel & Room": "Hotel i pokój",
  "Pax": "Uczestnicy",
  "Tour Cost": "Koszt wycieczki",
  "Extra": "Dodatki",
  "Collections": "Pobrane płatności",
  "Net Movement": "Ruch netto",
  "Net Amount": "Kwota netto",
  "Amount Due": "Kwota do zapłaty",
  "Agency Credit": "Nadpłata biura",
  "Settled": "Rozliczone",
  "Please quote the wire memo on your bank remittance for automatic reconciliation.": "Prosimy podać tytuł przelewu, aby umożliwić automatyczne rozliczenie płatności.",
  "Notes": "Uwagi",
  "Bank Name": "Nazwa banku",
  "Instructions": "Instrukcje",
  "Transfer Rail": "Metoda płatności",
  "Transfer Memo": "Tytuł przelewu",
  "fee": "opłata",
  "Active": "Aktywne",
  "All Cancelled": "Wszyscy anulowani",
  "Payment Due:": "Termin płatności:",
  "Pickup time pending reconfirmation": "Czas odbioru w oczekiwaniu na ponowne potwierdzenie",
  "Closed (Acknowledged)": "Zamknięte (potwierdzone)",
  "Review Acknowledged · Outstanding payment tracked in Ledger": "Recenzja potwierdzona · Zaległa płatność śledzona w księdze głównej",
  "Data Origin:": "Pochodzenie danych:",
  "Frozen Snapshot at Preparation": "Zamrożone zdjęcie podczas przygotowań",
  "Live Historical Context": "Żywy kontekst historyczny",
  "Statement values are saved snapshots frozen at preparation date. Later bookings and rate changes are not included.": "Wartości wyciągów to zapisane migawki zamrożone na dzień przygotowania. Późniejsze rezerwacje i zmiany cen nie są uwzględniane.",
  "Reference details are retrieved from live historical booking records.": "Dane referencyjne są pobierane z aktualnych historycznych zapisów rezerwacji.",
  "Adult": "Dorosły",
  "Child": "Dziecko",
  "Infant": "Niemowlę",
  "fees": "opłaty",
  "tours": "wycieczki",
  "Price Reduction": "Obniżka ceny",
  "Waived fee": "Opłata umorzona",
  "Waived Fee": "Opłata umorzona",
  "ledger adj.": "korekta księgowa",
  "Period Reconciliation": "Uzgodnienie okresu",
  "Activity Subtotal": "Suma operacji",
  "Wallet Transfers": "Transfery z portfela",
  "Net Period Activity": "Aktywność netto w okresie",
  "transfers": "transfery",
} as const;
const german = {
  "Total debits": "Summe der Belastungen", "Total credits": "Summe der Gutschriften",
  "Cancellation Fee": "Stornierungsgebühr",
  "Partial Cancel": "Teilweise storniert",
  "Cancelled Credit": "Stornogutschrift",
  "Cancel Fee": "Stornogebühr",
  "Transferred to Wallet": "Auf Guthabenkonto übertragen",
  "Total Activity Subtotal": "Zwischensumme Aktivitäten",
  "Standard policy fee": "Standardgebühr gemäß Richtlinie",
  "No verified receiving bank is configured. Contact Admin before transferring money.": "Es ist kein bestätigtes Empfängerkonto eingerichtet. Kontaktieren Sie die Administration vor einer Überweisung.",
  "Open Finance to view current payment instructions.": "Öffnen Sie Finanzen für aktuelle Zahlungsanweisungen.",
  "Include the statement reference with your bank transfer.": "Geben Sie bei Ihrer Überweisung die Abrechnungsreferenz an.",
  "Open Finance to review this credit.": "Öffnen Sie Finanzen, um diese Gutschrift zu prüfen.",
  "years": "Jahre",
  "Booking voucher": "Buchungsbestätigung", "Booking reference": "Buchungsnummer", "Show this voucher to your pickup or admission staff.": "Zeigen Sie diese Bestätigung bei der Abholung oder am Einlass vor.",
  "Confirmed": "Bestätigt", "Cancelled": "Storniert", "No show": "Nicht erschienen", "Completed": "Abgeschlossen",
  "This booking is cancelled. This voucher is not valid for admission.": "Diese Buchung wurde storniert. Diese Bestätigung berechtigt nicht zum Einlass.",
  "This booking was marked as no show. Contact your agency before travelling.": "Für diese Buchung wurde vermerkt, dass die Gäste nicht erschienen sind. Kontaktieren Sie Ihr Reisebüro vor der Anreise.",
  "This trip is completed. This document is a booking record.": "Diese Reise ist abgeschlossen. Dieses Dokument dient als Buchungsnachweis.",
  "When": "Termin", "Where": "Treffpunkt", "Guests": "Gäste", "Tour Time Slot": "Tour-Zeitfenster", "Pickup": "Abholung", "Pickup time": "Abholzeit", "Tour location": "Ort der Tour",
  "Your agency will confirm the pickup time. The Tour Time Slot is not the pickup time.": "Ihr Reisebüro bestätigt Ihnen die Abholzeit. Das Tour-Zeitfenster ist nicht die Abholzeit.",
  "Contact your agency to confirm hotel pickup details.": "Kontaktieren Sie Ihr Reisebüro, um die Details zur Hotelabholung zu bestätigen.",
  "Adults": "Erwachsene", "Children": "Kinder", "Infants": "Kleinkinder", "Selected extras": "Gebuchte Zusatzleistungen", "Before you go": "Vor Ihrer Reise", "Booked through": "Gebucht über",
  "Keep this PDF on your phone. It can be opened without signing in.": "Speichern Sie dieses PDF auf Ihrem Handy. Sie können es ohne Anmeldung öffnen.",
  "This voucher is not a payment receipt.": "Diese Bestätigung ist kein Zahlungsbeleg.", "Download the latest voucher if your booking or pickup details change.": "Laden Sie bei Änderungen an Ihrer Buchung oder Abholung die aktuelle Bestätigung herunter.",
  "Generated": "Erstellt am", "Version": "Version", "Partner statement": "Partnerabrechnung", "Private financial document for your agency.": "Vertrauliches Finanzdokument für Ihr Reisebüro.",
  "Statement reference": "Abrechnungsnummer", "Period": "Zeitraum", "Opening balance": "Anfangssaldo", "Closing balance": "Endsaldo", "Date": "Datum", "Reference": "Referenz", "Description": "Beschreibung", "Amount": "Betrag",
  "Draft": "Entwurf", "Awaiting review": "Prüfung ausstehend", "Disputed": "Beanstandet", "Resolved": "Geklärt", "Closed": "Abgeschlossen", "Voided": "Ungültig",
  "Draft — not issued": "Entwurf - noch nicht ausgestellt", "Audited correction": "Dokumentierte Korrektur", "Originally issued closing balance": "Ursprünglich ausgestellter Endsaldo", "Corrected closing balance": "Korrigierter Endsaldo",
  "Statement values are saved snapshots. Later bookings and rate changes are not included.": "Die Abrechnung basiert auf gespeicherten Werten. Spätere Buchungen und Preisänderungen sind nicht enthalten.",
  "Positive balance: your agency owes Fourth Piramida. Negative balance: Fourth Piramida owes your agency.": "Positiver Saldo: Ihr Reisebüro schuldet Fourth Piramida diesen Betrag. Negativer Saldo: Fourth Piramida schuldet Ihrem Reisebüro diesen Betrag.",
  "No transactions in this period.": "Keine Buchungen in diesem Zeitraum.",
  "Local time in Egypt": "Ortszeit in Ägypten", "Hotel pickup details pending": "Details zur Hotelabholung noch ausstehend",
  "Scan to verify": "Scannen zum Überprüfen", "Official Pass": "Offizieller Pass",
  "Journey Timeline": "Reiseablauf", "Meeting & Pickup": "Treffpunkt & Abholung",
  "Check-in (15m prior)": "Check-in (15 Min. vorher)", "Tour Experience": "Tourerlebnis",
  "Show this pass to your guide or pickup driver.": "Zeigen Sie diesen Pass Ihrem Guide oder Fahrer vor.",
  "Pickup Arranged": "Abholung bestätigt", "Scheduled pickup": "Geplante Abholung",
  "Room": "Zimmer", "Driver & meeting notes": "Fahrer- & Treffpunkt-Hinweise",
  "Statement of Account": "Kontoauszug",
  "Partner Account Details": "Partner-Kontodetails",
  "Statement Overview": "Abrechnungsübersicht",
  "Attention:": "Zu Händen:",
  "Period:": "Zeitraum:",
  "Generated:": "Erstellt am:",
  "Currency:": "Währung:",
  "Settlement:": "Abrechnung:",
  "Tour Charges": "Tour-Belastungen",
  "Guest Collections": "Gast-Zahlungen",
  "Tour & Service Details": "Tour- & Leistungsdetails",
  "Category": "Kategorie",
  "Bank Remittance & Payment Instructions": "Bank- & Überweisungsanweisungen",
  "Beneficiary": "Begünstigter",
  "Bank": "Bank",
  "SWIFT / BIC": "SWIFT / BIC",
  "Finance Desk": "Finanzabteilung",
  "Corporate Office": "Hauptsitz",
  "IBAN": "IBAN",
  "Account Number": "Kontonummer",
  "Mandatory Wire Memo": "Verwendungszweck",
  "Amount Due to Fourth Piramida:": "Fälliger Betrag an Fourth Piramida:",
  "Credit Balance in Agency Favor:": "Guthaben zugunsten der Agentur:",
  "Account Fully Settled · No outstanding payment required": "Konto vollständig ausgeglichen · Keine offene Zahlung erforderlich",
  "Available for tour bookings or wallet withdrawal": "Verfügbar für Tourbuchungen oder Wallet-Auszahlung",
  "Service Date:": "Leistungsdatum:",
  "Lead Guest:": "Hauptgast:",
  "Booking Charge": "Buchungsgebühr",
  "Guest Collection": "Gast-Zahlung",
  "Direct Wire Payment": "Banküberweisung",
  "Ledger Adjustment": "Hauptbuch-Korrektur",
  "Cancellation Charge": "Stornogebühr",
  "Excursion / Tour": "Ausflug / Tour",
  "Hotel & Room": "Hotel & Zimmer",
  "Pax": "Personen",
  "Tour Cost": "Tourkosten",
  "Extra": "Zusatzleistungen",
  "Collections": "Zahlungen",
  "Net Movement": "Nettobewegung",
  "Net Amount": "Nettobetrag",
  "Amount Due": "Fälliger Betrag",
  "Agency Credit": "Agenturguthaben",
  "Settled": "Ausgeglichen",
  "Please quote the wire memo on your bank remittance for automatic reconciliation.": "Bitte geben Sie den Verwendungszweck an, um eine automatische Zuordnung zu gewährleisten.",
  "Notes": "Hinweise",
  "Bank Name": "Bankname",
  "Instructions": "Anweisungen",
  "Transfer Rail": "Überweisungsart",
  "Transfer Memo": "Verwendungszweck",
  "fee": "Gebühr",
  "Active": "Aktiv",
  "All Cancelled": "Alle storniert",
  "Payment Due:": "Fälligkeitsdatum:",
  "Pickup time pending reconfirmation": "Abholzeit bis zur Rückbestätigung",
  "Closed (Acknowledged)": "Geschlossen (bestätigt)",
  "Review Acknowledged · Outstanding payment tracked in Ledger": "Überprüfung bestätigt · Ausstehende Zahlung im Hauptbuch nachverfolgt",
  "Data Origin:": "Datenherkunft:",
  "Frozen Snapshot at Preparation": "Eingefrorener Schnappschuss bei der Vorbereitung",
  "Live Historical Context": "Live-historischer Kontext",
  "Statement values are saved snapshots frozen at preparation date. Later bookings and rate changes are not included.": "Kontoauszugswerte sind gespeicherte Schnappschüsse, die am Erstellungsdatum eingefroren sind. Spätere Buchungen und Preisänderungen sind nicht inbegriffen.",
  "Reference details are retrieved from live historical booking records.": "Referenzdetails werden aus historischen Live-Buchungsdatensätzen abgerufen.",
  "Adult": "Erwachsener",
  "Child": "Kind",
  "Infant": "Kleinkind",
  "fees": "Gebühren",
  "tours": "Touren",
  "Price Reduction": "Preisminderung",
  "Waived fee": "Gebühr erlassen",
  "Waived Fee": "Gebühr erlassen",
  "ledger adj.": "Hauptbuch-Korrektur",
  "Period Reconciliation": "Periodenabgleich",
  "Activity Subtotal": "Zwischensumme Aktivitäten",
  "Wallet Transfers": "Wallet-Überweisungen",
  "Net Period Activity": "Netto-Periodenaktivität",
  "transfers": "Überweisungen",
} satisfies Record<keyof typeof polish, string>;
const arabic = {
  "Total debits": "إجمالي المبالغ المدينة", "Total credits": "إجمالي المبالغ الدائنة",
  "Cancellation Fee": "رسوم الإلغاء",
  "Partial Cancel": "إلغاء جزئي",
  "Cancelled Credit": "رصيد الإلغاء",
  "Cancel Fee": "رسوم الإلغاء",
  "Transferred to Wallet": "تم التحويل إلى المحفظة",
  "Total Activity Subtotal": "المجموع الفرعي للعمليات",
  "Standard policy fee": "رسوم سياسة الإلغاء القياسية",
  "No verified receiving bank is configured. Contact Admin before transferring money.": "لم يتم إعداد حساب بنكي موثّق لاستلام التحويلات. تواصل مع المسؤول قبل تحويل أي مبلغ.",
  "Open Finance to view current payment instructions.": "افتح الصفحة المالية لعرض تعليمات الدفع الحالية.",
  "Include the statement reference with your bank transfer.": "اذكر مرجع كشف الحساب مع التحويل البنكي.",
  "Open Finance to review this credit.": "افتح الصفحة المالية لمراجعة هذا الرصيد الدائن.",
  "years": "سنوات",
  "Booking voucher": "قسيمة الحجز", "Booking reference": "رقم الحجز", "Show this voucher to your pickup or admission staff.": "أظهر هذه القسيمة لموظف الاستقبال أو مسؤول النقل.",
  "Confirmed": "مؤكد", "Cancelled": "ملغى", "No show": "لم يحضر", "Completed": "مكتمل",
  "This booking is cancelled. This voucher is not valid for admission.": "هذا الحجز ملغى. هذه القسيمة غير صالحة للدخول.",
  "This booking was marked as no show. Contact your agency before travelling.": "تم تسجيل عدم حضور لهذا الحجز. تواصل مع وكالتك قبل السفر.",
  "This trip is completed. This document is a booking record.": "هذه الرحلة مكتملة. هذا المستند سجل للحجز.",
  "When": "الموعد", "Where": "المكان", "Guests": "الضيوف", "Tour Time Slot": "الفترة الزمنية للرحلة", "Pickup": "النقل", "Pickup time": "وقت النقل", "Tour location": "موقع الرحلة",
  "Your agency will confirm the pickup time. The Tour Time Slot is not the pickup time.": "ستؤكد وكالتك وقت النقل. الفترة الزمنية للرحلة ليست وقت النقل.",
  "Contact your agency to confirm hotel pickup details.": "تواصل مع وكالتك لتأكيد تفاصيل النقل من الفندق.",
  "Adults": "البالغون", "Children": "الأطفال", "Infants": "الرضع", "Selected extras": "الإضافات المختارة", "Before you go": "قبل الذهاب", "Booked through": "تم الحجز عبر",
  "Keep this PDF on your phone. It can be opened without signing in.": "احتفظ بهذه القسيمة على هاتفك. يمكنك فتحها دون تسجيل الدخول.",
  "This voucher is not a payment receipt.": "هذه القسيمة ليست إيصال دفع.", "Download the latest voucher if your booking or pickup details change.": "حمّل أحدث قسيمة إذا تغيرت تفاصيل الحجز أو النقل.",
  "Generated": "تاريخ الإصدار", "Version": "الإصدار", "Partner statement": "كشف حساب الشريك", "Private financial document for your agency.": "مستند مالي خاص بوكالتك.",
  "Statement reference": "رقم كشف الحساب", "Period": "الفترة", "Opening balance": "الرصيد الافتتاحي", "Closing balance": "الرصيد الختامي", "Date": "التاريخ", "Reference": "المرجع", "Description": "البيان", "Amount": "المبلغ",
  "Draft": "مسودة", "Awaiting review": "بانتظار المراجعة", "Disputed": "قيد الاعتراض", "Resolved": "تم الحل", "Closed": "مغلق", "Voided": "ملغى",
  "Draft — not issued": "مسودة — لم تصدر", "Audited correction": "تصحيح موثق", "Originally issued closing balance": "الرصيد الختامي عند الإصدار", "Corrected closing balance": "الرصيد الختامي المصحح",
  "Statement values are saved snapshots. Later bookings and rate changes are not included.": "قيم الكشف محفوظة عند إعداده. الحجوزات وتغييرات الأسعار اللاحقة غير مشمولة.",
  "Positive balance: your agency owes Fourth Piramida. Negative balance: Fourth Piramida owes your agency.": "الرصيد الموجب: وكالتك مدينة لفورث بيراميدا. الرصيد السالب: فورث بيراميدا مدينة لوكالتك.",
  "No transactions in this period.": "لا توجد معاملات في هذه الفترة.",
  "Local time in Egypt": "التوقيت المحلي في مصر", "Hotel pickup details pending": "تفاصيل النقل من الفندق قيد التأكيد",
  "Scan to verify": "امسح للتحقق", "Official Pass": "تصريح رسمي",
  "Journey Timeline": "مسار الرحلة", "Meeting & Pickup": "الالتقاء والاستقبال",
  "Check-in (15m prior)": "تسجيل الوصول (قبل 15 دقيقة)", "Tour Experience": "بدء الجولة",
  "Show this pass to your guide or pickup driver.": "أظهر هذا التصريح للمرشد أو سائق النقل.",
  "Pickup Arranged": "تم تأكيد وترتيب النقل", "Scheduled pickup": "وقت النقل المحدد",
  "Room": "الغرفة", "Driver & meeting notes": "تعليمات السائق والالتقاء",
  "Statement of Account": "كشف حساب رسمي",
  "Partner Account Details": "بيانات حساب الشريك",
  "Statement Overview": "ملخص كشف الحساب",
  "Attention:": "عناية:",
  "Period:": "الفترة:",
  "Generated:": "تاريخ الإصدار:",
  "Currency:": "العملة:",
  "Settlement:": "التسوية:",
  "Tour Charges": "رسوم الرحلات",
  "Guest Collections": "تحصيلات الضيوف",
  "Tour & Service Details": "تفاصيل الرحلة والخدمة",
  "Category": "التصنيف",
  "Bank Remittance & Payment Instructions": "تعليمات التحويل البنكي والسداد",
  "Beneficiary": "المستفيد",
  "Bank": "البنك",
  "SWIFT / BIC": "سويفت / بيك",
  "Finance Desk": "إدارة الحسابات",
  "Corporate Office": "المقر الرئيسي",
  "IBAN": "رقم الآيبان (IBAN)",
  "Account Number": "رقم الحساب",
  "Mandatory Wire Memo": "بيان التحويل المطلوب",
  "Amount Due to Fourth Piramida:": "المبلغ المستحق لشركة فورث بيراميدا:",
  "Credit Balance in Agency Favor:": "رصيد دائن لصالح الوكالة:",
  "Account Fully Settled · No outstanding payment required": "الحساب مسوى بالكامل · لا توجد مدفوعات مستحقة",
  "Available for tour bookings or wallet withdrawal": "متاح لحجوزات الرحلات أو السحب إلى المحفظة",
  "Service Date:": "تاريخ الرحلة:",
  "Lead Guest:": "الضيف الرئيسي:",
  "Booking Charge": "رسوم حجز الرحلة",
  "Guest Collection": "تحصيل من الضيف",
  "Direct Wire Payment": "تحويل بنكي مباشر",
  "Ledger Adjustment": "تسوية محاسبية",
  "Cancellation Charge": "رسوم إلغاء",
  "Excursion / Tour": "الرحلة / الجولة",
  "Hotel & Room": "الفندق والغرفة",
  "Pax": "عدد الأفراد",
  "Tour Cost": "تكلفة الرحلة",
  "Extra": "خدمات إضافية",
  "Collections": "التحصيلات",
  "Net Movement": "صافي الحركة",
  "Net Amount": "المبلغ الصافي",
  "Amount Due": "المبلغ المستحق",
  "Agency Credit": "رصيد دائن للوكالة",
  "Settled": "تمت التسوية",
  "Please quote the wire memo on your bank remittance for automatic reconciliation.": "يرجى كتابة بيان التحويل في إشعار البنك لضمان المطابقة والتسوية الفورية.",
  "Notes": "ملاحظات",
  "Bank Name": "اسم البنك",
  "Instructions": "التعليمات",
  "Transfer Rail": "طريقة التحويل",
  "Transfer Memo": "بيان التحويل",
  "fee": "رسوم",
  "Active": "نشط",
  "All Cancelled": "الكل ملغى",
  "Payment Due:": "تاريخ الاستحقاق:",
  "Pickup time pending reconfirmation": "وقت الاستلام في انتظار إعادة التأكيد",
  "Closed (Acknowledged)": "مغلق (معترف به)",
  "Review Acknowledged · Outstanding payment tracked in Ledger": "تم إقرار المراجعة · تم تتبع الدفعة المستحقة في دفتر الأستاذ",
  "Data Origin:": "أصل البيانات:",
  "Frozen Snapshot at Preparation": "لقطة مجمدة عند التحضير",
  "Live Historical Context": "السياق التاريخي الحي",
  "Statement values are saved snapshots frozen at preparation date. Later bookings and rate changes are not included.": "قيم كشف الحساب هي لقطات محفوظة مجمدة في تاريخ الإعداد. لا يتم تضمين الحجوزات اللاحقة وتغييرات الأسعار.",
  "Reference details are retrieved from live historical booking records.": "يتم استرداد التفاصيل المرجعية من سجلات الحجز التاريخية المباشرة.",
  "Adult": "بالغ",
  "Child": "طفل",
  "Infant": "رضيع",
  "fees": "رسوم",
  "tours": "رحلات",
  "Price Reduction": "تخفيض السعر",
  "Waived fee": "رسوم معفاة",
  "Waived Fee": "رسوم معفاة",
  "ledger adj.": "تعديل دفتري",
  "Period Reconciliation": "تسوية الفترة",
  "Activity Subtotal": "المجموع الفرعي للنشاط",
  "Wallet Transfers": "تحويلات المحفظة",
  "Net Period Activity": "صافي نشاط الفترة",
  "transfers": "تحويلات",
} satisfies Record<keyof typeof polish, string>;
export const documentLabelSources = Object.keys(polish);
export function documentTranslator(locale: DocumentLocale) {
  const translated = createUiTranslator(locale.messages, locale.templates);
  const stock = ({ pl: polish, de: german, ar: arabic } as Readonly<Record<string, Readonly<Record<string, string>>>>)[locale.locale.split("-")[0]!];
  return (source: string) => {
    if (!stock?.[source]) return translated(source);
    return (locale.labelMessages ?? locale.messages)[uiMessageId(source)] || stock[source]!;
  };
}
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
export function documentDate(date: Date, _locale?: string): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}
export function documentMoney(amount: string, currency: string, locale: string): string {
  // Prisma's decimal string stays exact; format the integer with BigInt, never a floating point conversion.
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(amount)) throw new RangeError("Invalid document amount.");
  const [whole = "0", fraction = ""] = amount.replace(/^-/, "").split(".");
  const formatter = new Intl.NumberFormat(locale, { useGrouping: true });
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
  const digits = new Intl.NumberFormat(locale, { useGrouping: false }).format(Number(fraction.padEnd(2, "0"))).padStart(2, new Intl.NumberFormat(locale).format(0));
  return `${amount.startsWith("-") ? "−" : ""}${formatter.format(BigInt(whole))}${separator}${digits} ${currency}`;
}
const css = `
@page{size:A4;margin:8mm 10mm 10mm}*{box-sizing:border-box}body{margin:0;color:#0b1329;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Roboto,DocumentSans,DocumentArabic,'Noto Sans',sans-serif;font-size:10px;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;padding-bottom:10px;border-bottom:1.5px solid #e8e4db}.brand{display:flex;align-items:center;gap:12px}.brand img{height:36px;width:auto;max-width:140px;object-fit:contain;display:block}.brand strong{font-size:14px;font-weight:900;letter-spacing:1.5px;color:#0b1329;display:block}.brand small{display:block;color:#856313;font-size:8px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-top:2px}.kicker{color:#856313;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:1.5px}h1{font-size:20px;font-weight:850;line-height:1.25;margin:4px 0 8px;overflow-wrap:anywhere;letter-spacing:-0.3px}h2{font-size:11px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;margin:0 0 6px;color:#0b1329}p{margin:3px 0}.muted{color:#64748b}.muted.subtitle{font-size:9.5px;font-weight:600;color:#64748b;margin:4px 0 8px}.hero{border-radius:12px;background:linear-gradient(135deg,#091024 0%,#111a36 60%,#19274d 100%);border:1.5px solid #d4af37;color:white;padding:16px 20px;margin-bottom:12px;break-inside:avoid;box-shadow:0 4px 16px rgba(9,16,36,0.08)}.hero .kicker{color:#e6c55a;font-size:9px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase}.hero p{color:#94a3b8;font-size:9px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;margin:0 0 3px}.reference{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:19px;letter-spacing:1px;font-weight:900;unicode-bidi:isolate;color:#ffffff}.hero-container{display:flex;justify-content:space-between;align-items:center;gap:16px}.hero-main{flex:1;min-width:0}.hero-meta{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;margin-top:6px}.hero-qr{display:flex;flex-direction:column;align-items:center;justify-content:center;background:#ffffff;border:1.5px solid #d4af37;border-radius:10px;padding:7px 9px;min-width:105px;max-width:105px;text-align:center;color:#091024;box-shadow:0 4px 12px rgba(0,0,0,0.15)}.hero-qr svg{width:76px;height:76px;display:block}.hero-qr .qr-label{font-size:8px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin-top:3px;display:block;color:#091024}.hero-qr .qr-badge{font-size:7px;color:#856313;font-weight:800;letter-spacing:1px;text-transform:uppercase;display:block}.status{display:inline-block;font-size:9px;border:1.5px solid #d4af37;border-radius:20px;padding:3px 12px;background:#091024;color:#e6c55a;font-weight:800;letter-spacing:0.8px;text-transform:uppercase}.status.alert{background:#450a0a;color:#fca5a5;border-color:#ef4444}.warning{border:1.5px solid #f97316;background:#fff7ed;color:#9a3412;border-radius:10px;padding:10px 14px;margin:10px 0;break-inside:avoid;font-weight:600}.timeline-card{border:1.5px solid #e2e8f0;border-radius:12px;background:#f8fafc;padding:12px 18px;margin:12px 0;break-inside:avoid}.timeline-title{color:#475569;font-size:9px;letter-spacing:1px;text-transform:uppercase;font-weight:800;margin-bottom:8px}.timeline{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}.timeline-step{display:flex;align-items:flex-start;gap:9px;flex:1}.timeline-dot{width:22px;height:22px;border-radius:50%;background:#091024;border:1.5px solid #d4af37;color:#ffffff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0}.timeline-connector{width:18px;height:2px;background:#cbd5e1;margin-top:10px;flex-shrink:0}.step-label{font-size:9.5px;font-weight:800;color:#091024}.step-time{font-size:11px;font-weight:800;color:#856313;margin-top:1px}.step-desc{font-size:8.5px;color:#64748b;margin-top:2px;line-height:1.35;overflow-wrap:anywhere}.cards{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}.card{border:1.5px solid #e2e8f0;border-radius:12px;padding:14px 16px;background:#ffffff;break-inside:avoid}.card.wide{grid-column:1/-1}.card-label{color:#64748b;font-size:9px;letter-spacing:1px;text-transform:uppercase;font-weight:800;margin-bottom:6px}.value{font-size:15px;font-weight:800;color:#091024;line-height:1.35;overflow-wrap:anywhere;letter-spacing:-0.2px}.value.small{font-size:13px}.detail{margin-top:8px}.guest-counts{display:flex;gap:20px;margin-top:10px}.guest-counts strong{font-size:18px;font-weight:900;color:#091024;display:block}.guest-counts span{color:#64748b;font-size:9px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px}.time-detail{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0 4px;padding:7px 12px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0}.time-detail span{font-size:9px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.5px}.time-detail b{font-size:16px;font-weight:850;color:#091024}.time-detail.highlight{background:#fefce8;border-color:#fde047}.time-detail.highlight b{color:#856313}.pickup-arranged-badge{display:inline-flex;align-items:center;gap:4px;border-radius:12px;padding:2px 8px;font-size:8.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;margin-bottom:6px}.room-badge{display:inline-block;border-radius:6px;padding:2px 6px;font-size:9px;font-weight:700;background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;margin-inline-start:6px}.pickup-notes{margin-top:8px;padding:8px 10px;border-radius:8px;background:#fafaf9;border:1px dashed #d6d3d1;font-size:9px;line-height:1.45;color:#44403c}.pickup-notes strong{color:#091024}.passenger-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;padding-top:8px;border-top:1px solid #f1f5f9}.passenger-chip{display:inline-flex;align-items:center;gap:4px;border-radius:6px;padding:3px 8px;font-size:8.5px;background:#f8fafc;border:1px solid #e2e8f0;color:#334155}.passenger-chip strong{color:#091024}.pending-location{background:#fffdfa;border-color:#e6d6ad}.pending-location .card-label{color:#8b6a2a}.instructions{white-space:pre-wrap;overflow-wrap:anywhere;border-inline-start:3.5px solid #d4af37;background:#faf9f5;border-radius:8px;padding:12px 16px;line-height:1.6;color:#334155;font-size:10px}.section{margin:12px 0;break-inside:auto}.section h2{break-after:avoid;font-size:11px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;margin:0 0 8px;color:#0b1329}.extras-list{margin:6px 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:6px}.extra-badge{display:inline-flex;align-items:center;gap:6px;border-radius:8px;padding:4px 10px;background:#fdfbf7;border:1px solid #e6d8ba;color:#091024;font-size:9.5px;font-weight:600;margin:0}.extra-badge .dot{color:#856313;font-weight:900}.contact{padding:12px 16px;border-radius:12px;background:#f8fafc;border:1.5px solid #e2e8f0;break-inside:avoid;margin-top:12px}.footnote{margin-top:8px;color:#94a3b8;font-size:7.5px;border-top:1px solid #e2e8f0;padding-top:6px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px}.numbers{direction:ltr;unicode-bidi:isolate}.summary{display:flex;gap:12px;margin:18px 0}.summary .card{flex:1}.closing{background:#091024;color:white;border-color:#d4af37}.closing .card-label{color:#d4af37}.closing .value{color:white}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.5px;margin:14px 0}thead{display:table-header-group}th{text-align:start;background:#f1f5f9;color:#334155;padding:9px 8px;font-size:9px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;border-bottom:1.5px solid #cbd5e1}td{padding:9px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top;overflow-wrap:anywhere}tbody tr{break-inside:avoid}tbody tr:nth-child(even){background:#fafcfd}td.amount,th.amount{text-align:end;white-space:nowrap;width:23%}.date-col{width:17%}.ref-col{width:20%}.correction{border-inline-start:3.5px solid #ad893b;background:#faf7ed;padding:14px 16px;border-radius:8px;break-inside:avoid}.line{display:flex;justify-content:space-between;gap:12px;margin:5px 0}ul{margin:8px 0;padding-inline-start:18px}li{margin:4px 0}.draft{font-size:16px;font-weight:800;color:#9b522d;text-align:center;background:#fff6ec;padding:10px;border-radius:10px;border:1px solid #f97316}.stmt-topbar{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;margin:0 0 10px;padding-bottom:8px;border-bottom:1.5px solid #e8e4db}.stmt-kicker{font-size:8px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#856313}.stmt-agency{font-size:17px;font-weight:850;color:#091024;line-height:1.2;margin:2px 0 0;letter-spacing:-0.3px}.stmt-meta-right{display:flex;align-items:center;gap:10px;text-align:end}.stmt-ref-box{display:flex;flex-direction:column;align-items:flex-end}.stmt-ref-lbl{font-size:7px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#64748b}.stmt-ref-val{font-size:12px;font-weight:800;color:#091024;letter-spacing:0.5px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}.stmt-status-badge{font-size:7.5px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;padding:3px 10px;border-radius:20px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155}.stmt-status-badge.alert{background:#fef2f2;border-color:#fca5a5;color:#991b1b}.stmt-status-badge.pending{background:#fffdf5;border-color:#e6c875;color:#854d0e}.stmt-status-badge.success{background:#f0fdf4;border-color:#86efac;color:#166534}.statement-meta-grid{display:grid;grid-template-columns:1.15fr 0.85fr;gap:14px;margin:2px 0 10px;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:9px 14px;box-shadow:0 1px 3px rgba(0,0,0,0.02)}.meta-box p{margin:2px 0;font-size:9px;color:#334155;line-height:1.35}.meta-box strong{color:#091024}.meta-title{font-size:8px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#856313;margin-bottom:3px}.partner-hero-name{font-size:14px;font-weight:850;color:#091024;line-height:1.25;margin:2px 0 3px;letter-spacing:-0.2px}.partner-legal{font-size:9.5px;font-weight:600;color:#64748b}.meta-sub-text{font-size:7.5px;color:#64748b;margin-top:2px}.overview-top-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:3px}.overview-line{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:2px 0;font-size:9.5px}.overview-line .lbl{font-weight:700;color:#475569;font-size:9px}.overview-line .val{font-weight:750;color:#091024;font-size:10px}.overview-line .val.ref{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:8px;font-weight:700;color:#334155;letter-spacing:0.2px}.overview-line .val.curr{font-size:10.5px;font-weight:850;color:#091024}.summary-4{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:9px 0}.summary-4 .card{padding:7px 10px;border:1px solid #e2e8f0;border-radius:9px;background:#ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.02)}.summary-4 .card .card-label-wrap{display:flex;justify-content:space-between;align-items:center;margin-bottom:2px}.summary-4 .card .card-label{font-size:7.5px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:#64748b}.summary-4 .card .value{font-size:12.5px;font-weight:900;color:#091024;line-height:1.25}.summary-4 .card .val-debit{color:#091024}.summary-4 .card .val-credit{color:#059669}.summary-4 .card.highlight{background:#0b1329;border:1.5px solid #d4af37;color:#ffffff}.summary-4 .card.highlight .card-label{color:#e6c55a}.summary-4 .card.highlight .value{color:#ffffff}.summary-4 .card .card-tag{font-size:6.5px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;padding:1px 4px;border-radius:5px;background:rgba(212,175,55,0.2);color:#fde68a;border:1px solid rgba(212,175,55,0.4)}.summary-4 .card .card-tag.credit{background:rgba(16,185,129,0.2);color:#a7f3d0;border-color:rgba(16,185,129,0.4)}.summary-4 .card .card-tag.settled{background:rgba(148,163,184,0.2);color:#cbd5e1;border-color:rgba(148,163,184,0.4)}.balance-banner{border-radius:8px;padding:6px 12px;margin:8px 0 10px;font-size:9px;font-weight:700;break-inside:avoid;display:flex;align-items:center;justify-content:space-between;gap:10px}.balance-banner.due{background:#faf8f5;border:1px solid #e8dfcf;border-inline-start:3.5px solid #856313;color:#292524}.balance-banner.credit{background:#f0fdf4;border:1px solid #bbf7d0;border-inline-start:3.5px solid #16a34a;color:#166534}.balance-banner.settled{background:#f8fafc;border:1px solid #e2e8f0;border-inline-start:3.5px solid #64748b;color:#334155}.balance-banner .memo-tag{background:#f4ece1;border:1px solid #d4af37;border-radius:4px;padding:1px 6px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-weight:800;color:#78350f}.remittance-card{border:1px solid #cbd5e1;background:#ffffff;border-radius:8px;padding:8px 12px;margin-top:10px;break-inside:avoid;box-shadow:0 1px 3px rgba(0,0,0,0.02)}.remittance-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid #f1f5f9}.remittance-head .title{font-size:8px;font-weight:850;letter-spacing:0.6px;text-transform:uppercase;color:#091024}.remittance-head .sub{font-size:7px;color:#64748b}.remittance-grid-modern{display:grid;grid-template-columns:repeat(3,1fr);gap:5px 10px}.rem-cell{min-width:0}.rem-label{font-size:6.5px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:#64748b;margin-bottom:0.5px;display:block}.rem-val{font-size:8px;font-weight:700;color:#0f172a}.rem-val.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:8px;letter-spacing:0.2px}.rem-cell.memo-highlight{background:#fefce8;border:1px solid #e6c875;border-radius:6px;padding:2.5px 6px}.rem-cell.memo-highlight .rem-label{color:#854d0e}.rem-cell.memo-highlight .rem-val{color:#78350f;font-weight:850;font-size:8.5px}.remittance-footer{margin-top:5px;padding-top:4px;border-top:1px solid #f1f5f9;display:flex;gap:10px;font-size:7px;color:#64748b}.remittance-footer strong{color:#334155}
.statement-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.5px;margin:8px 0}
.statement-table thead{display:table-header-group}
.statement-table th{background:#f8fafc;color:#1e293b;padding:4.5px 3.5px;font-size:7px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;border-bottom:1.5px solid #94a3b8;border-top:1px solid #e2e8f0;vertical-align:middle;line-height:1.2}
.statement-table th.col-num{text-align:end;padding-inline-end:3.5px}
.statement-table td{padding:3.5px 3.5px;border-bottom:1px solid #e2e8f0;vertical-align:middle;overflow-wrap:break-word}
.statement-table tbody tr{break-inside:avoid}
.statement-table tbody tr:nth-child(even){background:#fafcfd}
.statement-table tr.row-payment{background:#f0fdf4}.statement-table tr.row-wallet{background:#faf5ff}.statement-table .cancellation-badge{display:inline-block;font-size:6px;font-weight:800;color:#be123c;background:#ffe4e6;border:0.5px solid #fda4af;border-radius:3px;padding:0.5px 3.5px;margin-inline-start:3px;vertical-align:middle;text-transform:uppercase}.statement-table .partial-cancellation-badge{display:inline-block;font-size:6px;font-weight:800;color:#b45309;background:#fef3c7;border:0.5px solid #fcd34d;border-radius:3px;padding:0.5px 3.5px;margin-inline-start:3px;vertical-align:middle;text-transform:uppercase}.statement-table .wallet-badge{display:inline-block;font-size:6px;font-weight:800;color:#6d28d9;background:#f3e8ff;border:0.5px solid #d8b4fe;border-radius:3px;padding:0.5px 3.5px;margin-inline-start:3px;vertical-align:middle;text-transform:uppercase}.statement-table .credit-badge{display:inline-block;font-size:6px;font-weight:800;color:#047857;background:#d1fae5;border:0.5px solid #6ee7b7;border-radius:3px;padding:0.5px 3.5px;margin-inline-start:3px;vertical-align:middle;text-transform:uppercase}.statement-table .fee-sub{font-size:6.5px;color:#be123c;font-weight:700;margin-top:1px}.statement-table tr.table-subtotal-row td{background:#f1f5f9;font-weight:800;border-top:1.5px solid #94a3b8;border-bottom:1.5px solid #94a3b8;padding:4.5px 3.5px}.statement-table td.col-label{text-transform:uppercase;letter-spacing:0.3px;font-size:7px;color:#334155}
.statement-table .col-date{width:10%;font-weight:600;white-space:nowrap;unicode-bidi:isolate;direction:ltr}
.statement-table .col-tour{width:17%}
.statement-table .tour-ref-date{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:6.5px;font-weight:700;color:#1e40af;background:#f0f6ff;border:0.5px solid #bfdbfe;border-radius:2.5px;padding:0.5px 3px;margin-top:2px;display:inline-block;letter-spacing:0.2px;max-inline-size:100%;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;unicode-bidi:isolate}
.statement-table .fee-sub.text-amber{color:#b45309}
.statement-table .col-hotel{width:12%}
.statement-table .col-pax{width:9%;text-align:center}
.statement-table .col-cost{width:14%;text-align:end;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
.statement-table .col-extra{width:8%;text-align:end;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
.statement-table .col-collections{width:10%;text-align:end;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
.statement-table .col-net{width:10%;text-align:end;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
.statement-table .col-notes{width:10%;font-size:6.5px;color:#475569}
.statement-table .cost-with-fee{display:flex;flex-direction:column;align-items:flex-end;width:100%;overflow:hidden}
.statement-table .cost-breakdown-sub{font-size:5.5px;color:#b45309;font-weight:600;margin-top:1px;text-align:end;line-height:1.2;white-space:normal;word-break:break-word}.statement-table .cost-breakdown-sub.text-muted{color:#64748b}.statement-table .cost-breakdown-sub.font-normal{font-weight:400}
.statement-table .cost-cancelled{display:flex;flex-direction:column;align-items:flex-end}
.statement-table .tour-name{font-weight:750;font-size:8px;color:#0b1329;line-height:1.25}
.statement-table .tour-ref{font-size:7px;color:#856313;font-weight:700;margin-top:1px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
.statement-table .guest-sub{font-size:6.5px;color:#64748b;margin-top:1px}
.statement-table .hotel-name{font-weight:600;color:#1e293b;font-size:7.5px;line-height:1.2}
.statement-table .room-no{display:inline-block;font-size:6.5px;font-weight:700;color:#475569;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:4px;padding:0.5px 4px;margin-top:1px}
.statement-table .pax-badge{display:inline-block;font-size:7.5px;font-weight:800;color:#0f172a;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:1px 4px}
.statement-table .pax-sub{font-size:6.5px;color:#64748b;margin-top:1px}
.statement-table .amount-debit{font-weight:750;color:#0f172a}
.statement-table .amount-credit{font-weight:750;color:#059669}
.statement-table .amount-extra{font-weight:750;color:#0284c7}
.statement-table .extra-sub{display:none}
.statement-table .pax-cancelled{display:inline-block;font-size:5.5px;font-weight:750;color:#b45309;background:#fef3c7;border:0.5px solid #fde68a;border-radius:3px;padding:0.5px 2.5px;margin-top:1px;line-height:1.15;white-space:normal;max-width:100%;word-break:break-word}
.statement-table .pax-reduction{display:inline-block;font-size:5.5px;font-weight:750;color:#047857;background:#ecfdf5;border:0.5px solid #a7f3d0;border-radius:3px;padding:0.5px 2.5px;margin-top:1.5px;line-height:1.15;white-space:normal;max-width:100%;word-break:break-word}
.statement-table .fee-badge{display:inline-block;font-size:6.5px;font-weight:750;color:#b45309;background:#fffbeb;border:0.5px solid #fde68a;border-radius:3px;padding:0.5px 3px;margin-top:1px}
.statement-table .dash{color:#cbd5e1}
.statement-table .notes-text{font-size:6.5px;color:#334155;line-height:1.25;overflow-wrap:break-word;word-break:normal}
.statement-table .empty-cell{text-align:center;padding:14px;color:#64748b;font-style:italic}
.pdf-reconciliation-bar{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:7px 11px;margin:6px 0 10px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;font-size:8px;break-inside:avoid}
.pdf-reconciliation-title{font-size:7px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:#334155}
.pdf-reconciliation-items{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:7.5px}
.pdf-rec-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:5px;border:1px solid #e2e8f0;background:#ffffff}
.pdf-rec-pill.wallet{border-color:#d8b4fe;background:#faf5ff;color:#6d28d9}
.pdf-rec-pill.net{border-color:#cbd5e1;background:#0f172a;color:#ffffff;font-weight:800}
`;
export type DocumentAssets = Readonly<{ fontCss: string; logo: string }>;
function shell(title: string, content: string, locale: DocumentLocale, assets: DocumentAssets) {
  return `<!doctype html><html lang="${escapeHtml(locale.locale)}" dir="${locale.direction.toLowerCase() === "rtl" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${assets.fontCss}${css}</style></head><body><header><div class="brand"><img src="${assets.logo}" alt=""><div><strong>FOURTH PIRAMIDA</strong></div></div><div class="kicker">${escapeHtml(title)}</div></header>${content}</body></html>`;
}
export function voucherHtml(document: VoucherDocument, locale: DocumentLocale, assets: DocumentAssets) {
  const t = documentTranslator(locale), e = escapeHtml;
  const status = { CONFIRMED: t("Confirmed"), CANCELLED: t("Cancelled"), NO_SHOW: t("No show"), COMPLETED: t("Completed") }[document.status];
  const warning = document.status === "CANCELLED"
    ? t("This booking is cancelled. This voucher is not valid for admission.")
    : document.status === "NO_SHOW"
      ? t("This booking was marked as no show. Contact your agency before travelling.")
      : document.status === "COMPLETED"
        ? t("This trip is completed. This document is a booking record.")
        : null;
  const content = `<div class="hero"><div class="hero-container"><div class="hero-main"><div class="kicker">${e(t("Booking voucher"))}</div><h1>${e(document.title)}</h1><div class="hero-meta"><div><p>${e(t("Booking reference"))}</p><div class="reference" dir="ltr">${e(document.reference)}</div></div><span class="status ${document.status === "CANCELLED" || document.status === "NO_SHOW" ? "alert" : ""}">${e(status)}</span></div></div>${document.qrSvg ? `<div class="hero-qr"><div>${document.qrSvg}</div><span class="qr-label">${e(t("Scan to verify"))}</span><span class="qr-badge">${e(t("Official Pass"))}</span></div>` : ""}</div></div>
    ${warning ? `<div class="warning">${e(warning)}</div>` : `<p class="muted subtitle">${e(t("Show this voucher to your pickup or admission staff."))}</p>`}
    ${document.status === "CONFIRMED" ? `<div class="timeline-card"><div class="timeline-title">${e(t("Journey Timeline"))}</div><div class="timeline"><div class="timeline-step"><div class="timeline-dot">1</div><div><div class="step-label">${e(t("Meeting & Pickup"))}</div>${document.pickupNeedsReconfirmation ? `<div class="step-time muted-time">${e(t("Pickup time pending reconfirmation"))}</div>` : document.pickupTime ? `<div class="step-time">${e(document.pickupTime)}</div>` : ""}<div class="step-desc">${e(document.hotel ?? document.location ?? t("Hotel pickup details pending"))}</div></div></div><div class="timeline-connector"></div><div class="timeline-step"><div class="timeline-dot">2</div><div><div class="step-label">${e(t("Check-in (15m prior)"))}</div><div class="step-desc">${e(t("Show this pass to your guide or pickup driver."))}</div></div></div><div class="timeline-connector"></div><div class="timeline-step"><div class="timeline-dot">3</div><div><div class="step-label">${e(t("Tour Experience"))}</div>${document.startTime ? `<div class="step-time">${e(document.startTime)}</div>` : ""}<div class="step-desc">${e(document.title)}</div></div></div></div></div>` : ""}
    <div class="cards"><div class="card"><div class="card-label">${e(t("When"))}</div><div class="value">${e(documentDate(document.serviceDate, locale.locale))}</div>${document.startTime ? `<div class="time-detail"><span>${e(t("Tour Time Slot"))}</span><b class="numbers">${e(document.startTime)}</b></div>` : ""}<p class="muted">${e(document.timeZone === "Africa/Cairo" ? t("Local time in Egypt") : new Intl.DateTimeFormat(locale.locale, { timeZone: document.timeZone, timeZoneName: "long" }).formatToParts(document.serviceDate).find((part) => part.type === "timeZoneName")?.value ?? document.timeZone)}</p></div>
    <div class="card ${!document.hotel && !document.location ? "pending-location" : ""}"><div class="card-label">${e(t("Where"))}</div><div class="value small">${e(document.hotel ?? document.location ?? t("Hotel pickup details pending"))}${document.roomNumber ? `<span class="room-badge">${e(t("Room"))} ${e(document.roomNumber)}</span>` : ""}</div>${document.hotel || document.location ? `<p class="muted">${e(document.hotel ? t("Pickup") : t("Tour location"))}</p>` : ""}${document.hotel ? `<div class="detail">${document.pickupNeedsReconfirmation ? `<div class="time-detail highlight"><p class="muted">${e(t("Pickup time pending reconfirmation"))}</p></div>` : document.pickupArranged && document.pickupTime ? `<div class="pickup-arranged-badge">✓ ${e(t("Pickup Arranged"))}</div><div class="time-detail highlight"><span>${e(t("Pickup time"))}</span><b class="numbers">${e(document.pickupTime)}</b></div>${document.pickupNote ? `<div class="pickup-notes"><strong>${e(t("Driver & meeting notes"))}:</strong> ${e(document.pickupNote)}</div>` : ""}` : document.pickupTime ? `<div class="time-detail"><span>${e(t("Pickup time"))}</span><b class="numbers">${e(document.pickupTime)}</b></div>` : `<p class="muted">${e(t("Your agency will confirm the pickup time. The Tour Time Slot is not the pickup time."))}</p>`}</div>` : `<p class="muted">${e(t("Contact your agency to confirm hotel pickup details."))}</p>`}</div>
    <div class="card wide"><div class="card-label">${e(t("Guests"))}</div><div class="value">${e(document.guestName)}</div><div class="guest-counts">${[[t("Adults"), document.adults], [t("Children"), document.children], [t("Infants"), document.infants]].map(([label, count]) => `<div><strong>${e(new Intl.NumberFormat(locale.locale).format(Number(count)))}</strong><span>${e(label)}</span></div>`).join("")}</div>${document.passengers && document.passengers.length ? `<div class="passenger-chips">${document.passengers.map((p) => `<span class="passenger-chip"><strong>${e(p.name)}</strong>${p.ageGroup ? ` <span class="muted">(${e(t(p.ageGroup))})</span>` : ""}</span>`).join("")}</div>` : ""}</div></div>
    ${document.extras.length ? `<section class="section"><h2>${e(t("Selected extras"))}</h2><ul class="extras-list">${document.extras.map((extra) => `<li class="extra-badge"><span class="dot">✓</span><span>${e(extra)}</span></li>`).join("")}</ul></section>` : ""}
    ${document.instructions ? `<section class="section"><h2>${e(t("Before you go"))}</h2><p class="instructions">${e(document.instructions)}</p></section>` : ""}
    <div class="contact"><div class="card-label">${e(t("Booked through"))}</div><b>${e(document.agency)}</b>${document.agencyPhone ? `<p class="numbers">${e(document.agencyPhone)}</p>` : ""}<p>${e(t("Keep this PDF on your phone. It can be opened without signing in."))}</p></div>
    <div class="footnote"><p>${e(t("This voucher is not a payment receipt."))} ${e(t("Download the latest voucher if your booking or pickup details change."))}</p><p>${e(t("Version"))} ${document.version} · ${e(t("Generated"))} ${e(documentDate(document.generatedAt, locale.locale))}</p></div>`;
  const compact = (document.instructions?.length ?? 0) > 2000 || (document.passengers?.length ?? 0) > 12;
  const layout = compact ? `<style>.voucher-compact .hero{padding:14px 18px;margin-bottom:10px}.voucher-compact .cards{gap:8px;margin:8px 0}.voucher-compact .card{padding:10px 12px}.voucher-compact .timeline-card{padding:10px 14px;margin:8px 0}.voucher-compact .instructions{padding:10px 12px;line-height:1.45;orphans:3;widows:3}.voucher-compact .section{margin:8px 0}</style>` : "";
  return shell(t("Booking voucher"), `${layout}<div class="${compact ? "voucher-compact" : "voucher-standard"}">${content}</div>`, locale, assets);
}
export function statementHtml(document: StatementDocument, locale: DocumentLocale, assets: DocumentAssets) {
  const t = documentTranslator(locale), e = escapeHtml;
  const statuses: Record<string, string> = { PREPARED: t("Draft"), VOIDED: t("Voided"), AWAITING_PARTNER_REVIEW: t("Awaiting review"), DISPUTED: t("Disputed"), RESOLVED: t("Resolved"), CLOSED: t("Closed (Acknowledged)") };
  const cash = (value: string) => e(documentMoney(value, document.currency, locale.locale));
  const cashBare = (value: number | string) => {
    const num = typeof value === "number" ? value : parseFloat(value) || 0;
    const formatted = new Intl.NumberFormat(locale.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num);
    return e(formatted);
  };
  const closing = document.correction?.closing ?? document.closing;
  const closingNum = parseFloat(closing) || 0;

  const formatBankLabel = (key: string) => {
    const norm = key.trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (norm === "bankname" || norm === "bank") return t("Bank Name");
    if (norm === "swiftbic" || norm === "swift" || norm === "bic") return t("SWIFT / BIC");
    if (norm === "accountnumber" || norm === "accountno") return t("Account Number");
    if (norm === "beneficiary" || norm === "accountbeneficiary") return t("Beneficiary");
    if (norm === "instructions") return t("Instructions");
    if (norm === "transferrail" || norm === "rail") return t("Transfer Rail");
    if (norm === "transfermemo" || norm === "memo") return t("Transfer Memo");
    if (norm === "iban") return t("IBAN");
    return t(key);
  };

  let totalDebits = document.totalDebits != null ? parseFloat(document.totalDebits) || 0 : 0;
  let totalCredits = document.totalCredits != null ? parseFloat(document.totalCredits) || 0 : 0;
  if (document.totalDebits == null || document.totalCredits == null) {
    for (const line of document.lines) {
      const val = parseFloat(line.netMovement || (line as any).amount) || 0;
      if (val > 0) totalDebits += val;
      else totalCredits += Math.abs(val);
    }
  }

  let balanceBanner = "";
  if (Math.abs(closingNum) <= 0.005) {
    balanceBanner = `<div class="balance-banner settled"><div>${e(t("Account Fully Settled · No outstanding payment required"))}</div></div>`;
  } else if (closingNum > 0.005) {
    balanceBanner = `<div class="balance-banner due"><div><span>${e(t("Amount Due to Fourth Piramida:"))} <strong>${cash(closing)}</strong></span>${document.status === "CLOSED" ? ` · <span class="review-status">${e(t("Review Acknowledged · Outstanding payment tracked in Ledger"))}</span>` : ""}</div></div>`;
  } else {
    balanceBanner = `<div class="balance-banner credit"><div><span>${e(t("Credit Balance in Agency Favor:"))} <strong>${cash(closing)}</strong></span> · <span>${e(t("Open Finance to review this credit."))}</span></div></div>`;
  }

  const statusClass = document.status === "VOIDED" ? "alert" : document.status === "AWAITING_PARTNER_REVIEW" ? "pending" : document.status === "CLOSED" ? "success" : "";

  const content = `
    ${document.status === "PREPARED" ? `<div class="draft">${e(t("Draft — not issued"))}</div>` : ""}
    <div class="statement-meta-grid">
      <div class="meta-box">
        <div class="meta-title">${e(t("Partner Account Details"))}</div>
        <div class="partner-hero-name">${e(document.agency)}${document.companyDetails?.legalName && document.companyDetails.legalName !== document.agency ? ` <span class="partner-legal">(${e(document.companyDetails.legalName)})</span>` : ""}</div>
      </div>
      <div class="meta-box">
        <div class="overview-top-row">
          <div class="meta-title">${e(t("Statement Overview"))}</div>
          <span class="stmt-status-badge ${statusClass}">${e(statuses[document.status] ?? document.status)}</span>
        </div>
        <div class="overview-line"><span class="lbl">${e(t("Statement reference"))}:</span><span class="val ref numbers" dir="ltr">${e(document.reference)}</span></div>
        <div class="overview-line"><span class="lbl">${e(t("Period:"))}</span><span class="val numbers">${e(documentDate(document.periodStart, locale.locale))} – ${e(documentDate(new Date(document.periodEnd.getTime() - 86400000), locale.locale))}</span></div>
        <div class="overview-line"><span class="lbl">${e(t("Generated:"))}</span><span class="val numbers">${e(documentDate(document.generatedAt, locale.locale))}</span></div>
        <div class="overview-line"><span class="lbl">${e(t("Payment Due:"))}</span><span class="val numbers" style="font-weight:750;color:#92400e">${e(documentDate(new Date(document.periodEnd.getTime() + 14 * 86400000), locale.locale))} (Net 15)</span></div>
        <div class="overview-line"><span class="lbl">${e(t("Currency:"))}</span><span class="val curr">${e(document.currency)}</span></div>
        <div class="overview-line"><span class="lbl">${e(t("Data Origin:"))}</span><span class="val">${document.contextMode === "FROZEN_AT_PREPARATION" ? e(t("Frozen Snapshot at Preparation")) : e(t("Live Historical Context"))}</span></div>
      </div>
    </div>
    <div class="summary-4">
      <div class="card"><div class="card-label-wrap"><span class="card-label">${e(t("Opening balance"))}</span></div><div class="value numbers">${cash(document.opening)}</div></div>
      <div class="card"><div class="card-label-wrap"><span class="card-label">${e(t("Total debits"))}</span></div><div class="value numbers val-debit">+${cash(totalDebits.toFixed(2))}</div></div>
      <div class="card"><div class="card-label-wrap"><span class="card-label">${e(t("Total credits"))}</span></div><div class="value numbers val-credit">−${cash(totalCredits.toFixed(2))}</div></div>
      <div class="card highlight"><div class="card-label-wrap"><span class="card-label">${e(t("Closing balance"))}</span><span class="card-tag ${closingNum < -0.005 ? "credit" : closingNum === 0 ? "settled" : ""}">${closingNum > 0.005 ? e(t("Amount Due")) : closingNum < -0.005 ? e(t("Agency Credit")) : e(t("Settled"))}</span></div><div class="value numbers">${cash(closing)}</div></div>
    </div>
    ${balanceBanner}
    <table class="statement-table">
      <thead>
        <tr>
          <th class="col-date">${e(t("Date"))}</th>
          <th class="col-tour">${e(t("Excursion / Tour"))}</th>
          <th class="col-hotel">${e(t("Hotel & Room"))}</th>
          <th class="col-pax">${e(t("Pax"))}</th>
          <th class="col-cost col-num">${e(t("Tour Cost"))}</th>
          <th class="col-extra col-num">${e(t("Extra"))}</th>
          <th class="col-collections col-num">${e(t("Collections"))}</th>
          <th class="col-net col-num">${e(t("Net Amount"))}</th>
          <th class="col-notes">${e(t("Notes"))}</th>
        </tr>
      </thead>
      <tbody>
        ${(() => {
          let totalTableCost = 0;
          let totalTableTourCost = 0;
          let totalTableFees = 0;
          let totalTableExtra = 0;
          let totalTableCollections = 0;
          let totalTableNet = 0;
          const activityLines = document.lines.filter(
            (line) => !line.isWalletTransfer && line.category !== "Transferred to Wallet"
          );
          const rows = activityLines.map((line) => {
            const amountNum = parseFloat(line.amount) || 0;
            const isDebit = amountNum >= 0;
            const displayNet = isDebit ? `+${cash(line.amount)}` : cash(line.amount);
            totalTableNet += amountNum;

            const isBooking = Boolean(line.tourTitle || line.hotel || line.room || line.paxCount || line.serviceDate || line.category === "Booking Charge" || (line.reference && line.reference.startsWith("FP-")));

            const rawNote = line.notes?.trim() || "";
            const isNoteDuplicate = !rawNote || rawNote === line.tourTitle || rawNote === line.description ||
              (line.tourTitle && rawNote.includes(line.tourTitle) && rawNote.length < line.tourTitle.length + 25);
            const isExtraText = Boolean(line.extraLabel && (rawNote.includes(line.extraLabel) || line.extraLabel.includes(rawNote)));
            const cleanNote = (isNoteDuplicate || isExtraText) ? "" : rawNote
              .replace(/FICTIONAL TEN-MONTH DEMONSTRATION\.?\s*No real guests, payments or services\.?/gi, "")
              .replace(/\|\s*Booking:\s*[0-9a-f-]{32,36}/gi, "")
              .replace(/Booking:\s*[0-9a-f-]{32,36}/gi, "")
              .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
              .replace(/Private pickup upgrade|Lunch upgrade|Equipment rental/gi, "")
              .replace(/^[\s|,–—-]+|[\s|,–—-]+$/g, "")
              .trim();

            const isWallet = Boolean(line.isWalletTransfer || line.category === "Transferred to Wallet");
            const isPartialCancel = Boolean(line.badgeLabel === "Partial Cancel");
            const isCancel = !isPartialCancel && Boolean(line.isCancellation || line.category === "Cancellation Fee" || line.category === "No-Show Fee");
            const rowClass = isWallet ? "row-wallet" : !isBooking && amountNum < 0 ? "row-payment" : "";

            if (line.tourCost) {
              const tc = parseFloat(line.tourCost) || 0;
              totalTableCost += tc;
              if (!isCancel) {
                totalTableTourCost += tc;
              } else {
                totalTableFees += (line.cancellationFee != null ? parseFloat(line.cancellationFee) : tc) || 0;
              }
            }
            if (isPartialCancel && line.cancellationFee) {
              const fee = parseFloat(line.cancellationFee) || 0;
              totalTableCost += fee;
              totalTableFees += fee;
            }

            const extraCostNum = line.extraCost ? parseFloat(line.extraCost) : 0;
            if (extraCostNum > 0) totalTableExtra += extraCostNum;
            const extraDisplay = extraCostNum > 0
              ? `<div class="amount-extra">+${cash(line.extraCost!)}</div>`
              : `<span class="dash">—</span>`;

            const collectionsNum = line.collectionMovement ? Number(line.collectionMovement) : line.collections ? -Number(line.collections) : 0;
            if (collectionsNum !== 0) totalTableCollections += collectionsNum;
            const collectionsDisplay = collectionsNum !== 0
              ? `<span class="${collectionsNum > 0 ? "amount-debit" : "amount-credit"}">${collectionsNum > 0 ? "+" : ""}${cash(collectionsNum.toFixed(2))}</span>`
              : `<span class="dash">—</span>`;

            return `<tr class="${rowClass}">
              <td class="col-date">
                <div>${e(documentDate(line.serviceDate ? new Date(line.serviceDate) : line.date, locale.locale))}</div>
                ${line.reference ? `<div class="tour-ref-date" dir="ltr">${e(line.reference)}</div>` : ""}
              </td>
              <td class="col-tour">
                <div class="tour-name">
                  ${e(line.tourTitle ?? line.description ?? t("Tour & Service Details"))}
                  ${line.badgeLabel ? `<span class="${isPartialCancel ? "partial-cancellation-badge" : isCancel ? "cancellation-badge" : isWallet ? "wallet-badge" : "credit-badge"}">${e(t(line.badgeLabel))}</span>` : ""}
                </div>
              </td>
              <td class="col-hotel">
                ${line.hotel ? `<div class="hotel-name">${e(line.hotel)}</div>` : `<span class="dash">—</span>`}
                ${line.room ? `<div class="room-no">${e(t("Room"))} ${e(line.room)}</div>` : ""}
              </td>
              <td class="col-pax">
                ${(() => {
                  if (isPartialCancel) {
                    return `<div class="pax-badge">${e(line.paxCount ?? "")}</div>
                      ${line.paxBreakdown ? `<div class="pax-sub">${e(line.paxBreakdown)}</div>` : ""}
                      ${line.cancelledPaxBreakdown ? `<div class="pax-cancelled">−${e(line.cancelledPaxBreakdown)} ${e(t("Cancelled"))}</div>` : ""}
                      ${line.cancelledEntitlementAmount && Number(line.cancelledEntitlementAmount) > 0 ? `<div class="pax-reduction">−${cash(line.cancelledEntitlementAmount)} ${e(t("Price Reduction"))}</div>` : ""}`;
                  }
                  if (isCancel) {
                    return `<div class="pax-badge">${e(line.paxCount ?? t("Cancelled"))}</div>
                      <div class="pax-cancelled">${e(t("All Cancelled"))}</div>`;
                  }
                  return `${line.paxCount ? `<div class="pax-badge">${e(line.paxCount)}</div>` : `<span class="dash">—</span>`}
                    ${line.paxBreakdown ? `<div class="pax-sub">${e(line.paxBreakdown)}</div>` : ""}`;
                })()}
              </td>
              <td class="col-cost col-num">
                ${(() => {
                  if (isPartialCancel) {
                    const activeCost = parseFloat(line.tourCost ?? "0") || 0;
                    const feeNum = line.cancellationFee != null ? parseFloat(line.cancellationFee) : null;
                    const feeStatus = line.cancellationFeeStatus;
                    const hasFee = feeNum !== null && feeNum > 0;
                    const isZeroOrWaived = Boolean(line.hasZeroFee || feeNum === 0 || feeStatus === "WAIVED");
                    return `<div class="cost-with-fee">
                      <span class="amount-debit">+${cash(activeCost.toFixed(2))}</span>
                      ${hasFee ? `<div class="cost-breakdown-sub">(+${cashBare(feeNum!)} ${e(t("fee"))})</div>` : isZeroOrWaived && line.cancellationFee != null ? `<div class="cost-breakdown-sub text-muted font-normal">(0.00 ${e(t(feeStatus === "WAIVED" ? "Waived fee" : "fee"))})</div>` : ""}
                    </div>`;
                  }
                  if (isCancel) {
                    const fee = line.cancellationFee != null ? parseFloat(line.cancellationFee) : (parseFloat(line.tourCost ?? "0") || 0);
                    const isWaived = line.cancellationFee === "0.00" || line.cancellationFeeStatus === "WAIVED" || (fee === 0 && Boolean(line.hasZeroFee));
                    return `<div class="cost-cancelled">
                      <span class="${fee > 0 ? "amount-debit" : "muted"}">${fee > 0 ? `+${cash(fee.toFixed(2))}` : cash("0.00")}</span>
                      <div class="fee-sub">${e(t(isWaived ? "Waived Fee" : "Cancellation Fee"))}</div>
                    </div>`;
                  }
                  if (line.tourCost) {
                    return `<span class="amount-debit">+${cash(line.tourCost)}</span>`;
                  }
                  return `<span class="dash">—</span>`;
                })()}
              </td>
              <td class="col-extra col-num">${extraDisplay}</td>
              <td class="col-collections col-num">${collectionsDisplay}</td>
              <td class="col-net col-num"><bdi class="${isDebit ? "amount-debit" : "amount-credit"}">${displayNet}</bdi></td>
              <td class="col-notes">${(() => {
                if (isPartialCancel) {
                  const summary = `${e(t("Partial Cancel"))} (${line.cancelledPaxBreakdown ? `−${e(line.cancelledPaxBreakdown)} · ` : ""}${line.cancelledEntitlementAmount && Number(line.cancelledEntitlementAmount) > 0 ? `−${cash(line.cancelledEntitlementAmount)} ${e(t("Price Reduction"))} · ` : ""}${line.cancellationFee && parseFloat(line.cancellationFee) > 0 ? `+${cash(line.cancellationFee)} ${e(t("fee"))}` : `0.00 ${e(t("fee"))}`})`;
                  return `<div class="notes-text">${cleanNote ? `${e(cleanNote)} · ` : ""}${summary}</div>`;
                }
                if (cleanNote) return `<div class="notes-text">${e(cleanNote)}</div>`;
                if (isCancel) return `<div class="notes-text">${e(t("Standard policy fee"))}</div>`;
                if (isWallet) return `<div class="notes-text">${e(t("Transferred to Wallet"))}</div>`;
                return `<span class="dash">—</span>`;
              })()}</td>
            </tr>`;
          }).join("");

          const bodyContent = rows || `<tr><td colspan="9" class="empty-cell">${e(t("No transactions in this period."))}</td></tr>`;
          const tableLedgerDelta = Math.round((totalTableNet - (totalTableCost + totalTableExtra + totalTableCollections)) * 100) / 100;
          const subtotalRow = activityLines.length > 0 ? `<tr class="table-subtotal-row">
              <td colspan="4" class="col-label">${e(t("Total Activity Subtotal"))}</td>
              <td class="col-cost col-num">
                ${totalTableCost > 0 ? `+${cash(totalTableCost.toFixed(2))}` : `<span class="dash">—</span>`}
                ${totalTableCost > 0 || Math.abs(tableLedgerDelta) > 0.005 ? `<div class="cost-breakdown-sub text-muted font-normal">${totalTableTourCost > 0 ? `+${cashBare(totalTableTourCost)} ${e(t("tours"))} · ` : ""}${totalTableFees > 0 ? `+${cashBare(totalTableFees)}` : "0.00"} ${e(t("fees"))}${Math.abs(tableLedgerDelta) > 0.005 ? ` · ${tableLedgerDelta > 0 ? "+" : ""}${cashBare(tableLedgerDelta)} ${e(t("ledger adj."))}` : ""}</div>` : ""}
              </td>
              <td class="col-extra col-num">${totalTableExtra > 0 ? `+${cash(totalTableExtra.toFixed(2))}` : `<span class="dash">—</span>`}</td>
              <td class="col-collections col-num">${totalTableCollections !== 0 ? `<span class="${totalTableCollections > 0 ? "amount-debit" : "amount-credit"}">${totalTableCollections > 0 ? "+" : ""}${cash(totalTableCollections.toFixed(2))}</span>` : `<span class="dash">—</span>`}</td>
              <td class="col-net col-num"><bdi class="${totalTableNet >= 0 ? "amount-debit" : "amount-credit"}">${totalTableNet >= 0 ? "+" : ""}${cash(totalTableNet.toFixed(2))}</bdi></td>
              <td class="col-notes"></td>
            </tr>` : "";
          return `${bodyContent}${subtotalRow}</tbody>`;
        })()}
    </table>
    ${document.walletTransfers && document.walletTransfers.itemCount > 0 ? (() => {
      const walletAmt = parseFloat(document.walletTransfers.totalAmount) || 0;
      const periodNet = Math.round((totalDebits - totalCredits) * 100) / 100;
      const activityNet = Math.round((periodNet - walletAmt) * 100) / 100;
      return `<div class="pdf-reconciliation-bar">
        <span class="pdf-reconciliation-title">${e(t("Period Reconciliation"))}</span>
        <div class="pdf-reconciliation-items">
          <span class="pdf-rec-pill"><span>${e(t("Activity Subtotal"))}:</span> <strong>${activityNet >= 0 ? "+" : ""}${cash(activityNet.toFixed(2))}</strong></span>
          <span class="pdf-rec-pill wallet"><span>${e(t("Wallet Transfers"))} (${document.walletTransfers.itemCount} ${e(t("transfers"))}):</span> <strong>${walletAmt >= 0 ? "+" : ""}${cash(walletAmt.toFixed(2))}</strong></span>
          <span>=</span>
          <span class="pdf-rec-pill net"><span>${e(t("Net Period Activity"))}:</span> ${periodNet >= 0 ? "+" : ""}${cash(periodNet.toFixed(2))}</span>
        </div>
      </div>`;
    })() : ""}
    ${document.correction ? `<section class="correction"><h2>${e(t("Audited correction"))}</h2><div class="line"><span>${e(t("Originally issued closing balance"))}</span><bdi>${cash(document.correction.originalClosing)}</bdi></div><div class="line"><b>${e(t("Corrected closing balance"))}</b><bdi>${cash(document.correction.closing)}</bdi></div><p class="instructions">${e(document.correction.reason)}</p><p class="muted">${e(documentDate(document.correction.date, locale.locale))}</p></section>` : ""}
    <div class="remittance-card">
      <div class="remittance-head">
        <div class="title">${e(t("Bank Remittance & Payment Instructions"))}</div>
        <div class="sub">${e(t("Include the statement reference with your bank transfer."))}</div>
      </div>
      ${document.bankDetails?.methods?.length ? document.bankDetails.methods.map(method => `<h3>${e(method.name)}</h3><div class="remittance-grid-modern">${Object.entries(method.details).map(([label,value]) => `<div class="rem-cell"><span class="rem-label">${e(formatBankLabel(label))}</span><span class="rem-val">${e(value)}</span></div>`).join("")}</div>`).join("") : document.bankDetails?.iban || document.bankDetails?.accountNumber ? `<div class="remittance-grid-modern">${[["Beneficiary",document.bankDetails.beneficiary],["Bank",document.bankDetails.bankName],["IBAN",document.bankDetails.iban],["SWIFT / BIC",document.bankDetails.swiftBic],["Account Number",document.bankDetails.accountNumber]].filter(([,value]) => Boolean(value)).map(([label,value]) => `<div class="rem-cell"><span class="rem-label">${e(formatBankLabel(label!))}</span><span class="rem-val">${e(value)}</span></div>`).join("")}</div>` : `<p>${e(t("No verified receiving bank is configured. Contact Admin before transferring money."))}</p>`}
      <div class="rem-cell memo-highlight"><span class="rem-label">${e(t("Mandatory Wire Memo"))}</span><span class="rem-val mono numbers" dir="ltr">${e(document.reference)}</span></div>
      <div class="remittance-footer">
        <div>${e(t("Open Finance to view current payment instructions."))}</div>
      </div>
    </div>
    <div class="footnote">
      <p>${document.contextMode === "FROZEN_AT_PREPARATION" ? e(t("Statement values are saved snapshots frozen at preparation date. Later bookings and rate changes are not included.")) : e(t("Reference details are retrieved from live historical booking records."))}</p>
      <p>${e(t("Generated"))} ${e(documentDate(document.generatedAt, locale.locale))} · Ref: ${e(document.reference)}</p>
    </div>`;
  return shell(t("Partner statement"), content, locale, assets);
}
