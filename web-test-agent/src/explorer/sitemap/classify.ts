import { normalizeLabel } from '../../safety/action-classifier';
import { FieldInfo, FormClassification, FormInfo } from './model';

// ============================================================
// Form classification – web-test-agent / src/explorer/sitemap/classify.ts
// Deterministic: field types first, then Vietnamese / English words in
// labels, names, placeholders, the submit label and the heading. No LLM.
// Order: register, login, search, contact, other (a register form also
// has a password field, so it is checked before login).
// ============================================================

/**
 * Inputs that are not for a person, by name / id: captcha tokens and honeypots.
 * The extractor also drops invisible ones (0–2px, clipped, off-screen, aria-hidden);
 * this name check also cleans site maps saved before that rule existed.
 */
export function isNonUserField(f: Pick<FieldInfo, 'name' | 'id' | 'type'>): boolean {
  if (['hidden', 'submit', 'button', 'reset', 'image'].includes(f.type)) return true;
  const sig = `${f.name ?? ''} ${f.id ?? ''}`;
  return /captcha|turnstile/i.test(sig) || /honey|(^|[\s\[_-])hp([\s\]_-]|$)|ohnohoney|ak_hp/i.test(sig);
}

/** The fields of a form a person fills (captcha / honeypot / hidden left out) */
export function userFields(form: Pick<FormInfo, 'fields'>): FieldInfo[] {
  return form.fields.filter((f) => !isNonUserField(f));
}

const WORDS = {
  login: /\b(log ?in|sign ?in|signin|login|dang nhap|username|user name|ten dang nhap)\b/,
  register: /\b(register|registration|sign ?up|signup|create (an )?account|dang ky|tao tai khoan|confirm password|repeat password|retype|xac nhan mat khau|nhap lai mat khau)\b/,
  search: /\b(search|tim kiem|tim|query|keyword|tu khoa)\b/,
  contact: /\b(contact|message|your message|lien he|tin nhan|noi dung|feedback|gop y|subject|chu de)\b/,
  email: /\b(e ?mail|mail|thu dien tu)\b/,
  name: /\b(name|full name|ho ten|ho va ten|ten)\b/,
};

function words(f: FieldInfo): string {
  return normalizeLabel([f.label, f.name, f.id, f.placeholder, f.autocomplete].filter(Boolean).join(' '));
}

const isTextLike = (f: FieldInfo) => ['text', 'email', 'tel', 'url', 'search', ''].includes(f.type);

export function classifyForm(form: Pick<FormInfo, 'fields' | 'submit' | 'heading' | 'name' | 'action' | 'selector'>): FormClassification {
  const fields = form.fields.filter((f) => !['hidden', 'submit', 'button', 'reset', 'image'].includes(f.type));
  const context = normalizeLabel([form.submit?.label, form.heading, form.name, form.action, form.selector].filter(Boolean).join(' '));
  const all = `${context} ${fields.map(words).join(' ')}`;
  const passwords = fields.filter((f) => f.type === 'password');
  const emailish = fields.filter((f) => f.type === 'email' || WORDS.email.test(words(f)));
  const textish = fields.filter(isTextLike);
  const evidence: string[] = [];

  // register: two password fields, or register words with a password / several identity fields
  if (passwords.length >= 2) evidence.push(`${passwords.length} ô mật khẩu (có ô xác nhận)`);
  if (WORDS.register.test(all)) evidence.push(`từ khoá đăng ký: "${WORDS.register.exec(all)?.[0]}"`);
  if (passwords.length >= 2 || (WORDS.register.test(all) && (passwords.length >= 1 || fields.length >= 3))) {
    return { kind: 'register', evidence };
  }
  evidence.length = 0;

  // login: exactly one password field plus one identity field, few fields
  if (passwords.length === 1 && fields.length <= 4 && (emailish.length >= 1 || textish.length >= 1)) {
    evidence.push('1 ô mật khẩu');
    evidence.push(emailish.length ? 'ô email' : 'ô tên đăng nhập');
    if (WORDS.login.test(all)) evidence.push(`từ khoá đăng nhập: "${WORDS.login.exec(all)?.[0]}"`);
    return { kind: 'login', evidence };
  }

  // search: a search input, or a single text field with search words
  const searchType = fields.find((f) => f.type === 'search');
  if (searchType) return { kind: 'search', evidence: ['ô kiểu search'] };
  if (textish.length === 1 && fields.length <= 2 && passwords.length === 0 && WORDS.search.test(all)) {
    return { kind: 'search', evidence: [`1 ô văn bản, từ khoá tìm kiếm: "${WORDS.search.exec(all)?.[0]}"`] };
  }

  // contact: a message area with an email / name, or contact words with a textarea
  const textarea = fields.find((f) => f.type === 'textarea');
  if (textarea && (emailish.length >= 1 || WORDS.contact.test(all))) {
    return {
      kind: 'contact',
      evidence: ['ô nội dung nhiều dòng', ...(emailish.length ? ['ô email'] : []), ...(WORDS.contact.test(all) ? [`từ khoá liên hệ: "${WORDS.contact.exec(all)?.[0]}"`] : [])],
    };
  }
  if (WORDS.contact.test(context) && emailish.length >= 1 && passwords.length === 0) {
    return { kind: 'contact', evidence: [`từ khoá liên hệ: "${WORDS.contact.exec(context)?.[0]}"`, 'ô email'] };
  }

  return { kind: 'other', evidence: [`${fields.length} ô, không khớp quy tắc nào`] };
}
