// The registration form's field model and its two checks (Issue #44): validateForm for a form an
// admin builds, and validateAnswers for what an applicant sends. The builder, its preview, the
// public /apply page and the submit endpoint all use this file, so the browser and the server agree
// on what a valid form and a valid answer are, the way both import paths share formRows.ts. It has
// no imports, so it runs unchanged in Deno, Node, Vite and a Cloudflare Pages Function.
//
// Answers are one JSON object keyed by field id. An id never changes when its question is renamed or
// moved, so every answer stays matched to the question it was given for.

export const FIELD_TYPES = ['short_text', 'paragraph', 'radio', 'checkbox', 'dropdown'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Types whose answer must come from the field's options: one for radio and dropdown, any for checkbox. */
export const CHOICE_TYPES: readonly FieldType[] = ['radio', 'checkbox', 'dropdown'];

export const FIXED_FIELDS = ['full_name', 'giki_email', 'phone', 'department'] as const;
export type FixedField = (typeof FIXED_FIELDS)[number];

export interface Field {
  id: string;
  type: FieldType;
  title: string;
  description: string;
  required: boolean;
  /** Radio, checkbox and dropdown only. */
  options?: string[];
  /** Marks a protected field: the app reads it to turn a response into a candidate. */
  fixed?: FixedField;
}

export interface FormDefinition {
  title: string;
  description: string;
  fields: Field[];
}

/** Accepted answers by field id: text for short_text, paragraph, radio and dropdown; option texts for checkbox. */
export type Answers = Record<string, string | string[]>;

// ---------------------------------------------------------------------------------------------------
// PROVISIONAL. Issue #44 and docs/v2-plan.md leave the values below open. They are working defaults
// until the lead confirms them; change them here only, and the database checks must match.
//   - GIKI_EMAIL_DOMAIN is spelled as in docs/v2-plan.md ("u2023123@gik.edu.pk"). Confirm the real
//     student email domain before /apply goes live, or every real address could be refused.
//   - Phone accepts 03XXXXXXXXX, +923XXXXXXXXX and 923XXXXXXXXX (spaces and dashes ignored) and keeps
//     the 03XXXXXXXXX form, like the phone numbers candidates have today.
//   - Department is free text (short_text), not a dropdown of departments.
//   - FORM_LIMITS: the issue sets no sizes. These only keep forms and submissions bounded.
//   - Not included: the V2 plan's per-question max length and checkbox min/max selections, which
//     Issue #44's field model doesn't have.
// ---------------------------------------------------------------------------------------------------

export const GIKI_EMAIL_DOMAIN = 'gik.edu.pk';

export const FORM_LIMITS = {
  fields: 100,
  formTitle: 200,
  questionTitle: 300,
  description: 2000,
  options: 50,
  optionText: 200,
  shortAnswer: 300,
  longAnswer: 5000,
} as const;

/**
 * Every form has these four required fields and admins can't delete them. An admin may change their
 * title and description, nothing else. Each one's id is its fixed marker, so their ids stay stable
 * without the builder having to remember them.
 */
export const PROTECTED_FIELDS: readonly Readonly<Field & { fixed: FixedField }>[] = [
  { id: 'full_name', fixed: 'full_name', type: 'short_text', title: 'Full name', description: '', required: true },
  { id: 'giki_email', fixed: 'giki_email', type: 'short_text', title: 'GIKI email', description: '', required: true },
  { id: 'phone', fixed: 'phone', type: 'short_text', title: 'Phone', description: '', required: true },
  { id: 'department', fixed: 'department', type: 'short_text', title: 'Department', description: '', required: true },
];

// "u", the 4-digit entry year, 3 more digits. Reg no. and batch are read from it later (Issue #44, step 6).
const GIKI_EMAIL_PATTERN = new RegExp(`^u\\d{7}@${GIKI_EMAIL_DOMAIN.replaceAll('.', '\\.')}$`);
const PAKISTANI_MOBILE_PATTERN = /^(?:\+92|92|0)(3\d{9})$/;

// PostgreSQL can't store a NUL character in text or jsonb, or an unpaired UTF-16 surrogate in jsonb,
// so text with either is refused here rather than failing at the write. With the u flag, \p{Cs} only
// matches an unpaired surrogate: a valid pair, such as an emoji, reads as one ordinary character.
const UNSTORABLE_TEXT = /[\u0000\p{Cs}]/u;
const UNSTORABLE = "has characters that can't be saved";

/** The email in lower case if it has the GIKI student pattern, otherwise null. It says nothing about who owns it. */
export function normalizeGikiEmail(text: string): string | null {
  const email = text.trim().toLowerCase();
  return GIKI_EMAIL_PATTERN.test(email) ? email : null;
}

/** The number as 03XXXXXXXXX if it is a Pakistani mobile number, otherwise null. */
export function normalizePakistaniMobile(text: string): string | null {
  const match = PAKISTANI_MOBILE_PATTERN.exec(text.replace(/[\s-]/g, ''));
  return match ? `0${match[1]}` : null;
}

// ----------------------------------------------------------------------------------------- the form

export type FormValidation = { ok: true; form: FormDefinition } | { ok: false; error: string };

const FIELD_KEYS = new Set(['id', 'type', 'title', 'description', 'required', 'options', 'fixed']);
// Starting with a letter or digit keeps ids like "__proto__" out of the answers object.
const FIELD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * Checks a form definition an admin built: every question well formed, ids unique, and the four
 * protected fields present once each, unchanged apart from their title and description. Returns the
 * first problem found, numbered as the admin sees the questions.
 */
export function validateForm(input: unknown): FormValidation {
  if (!isRecord(input)) return { ok: false, error: 'A form must be an object' };
  const { title, description, fields } = input;
  if (!isText(title, 1, FORM_LIMITS.formTitle)) {
    return { ok: false, error: `The form title must be 1 to ${FORM_LIMITS.formTitle} characters` };
  }
  if (!isText(description, 0, FORM_LIMITS.description)) {
    return { ok: false, error: `The form description must be at most ${FORM_LIMITS.description} characters` };
  }
  if (UNSTORABLE_TEXT.test(title) || UNSTORABLE_TEXT.test(description)) {
    return { ok: false, error: `The form title or description ${UNSTORABLE}` };
  }
  if (!Array.isArray(fields)) return { ok: false, error: 'A form needs a list of questions' };
  if (fields.length > FORM_LIMITS.fields) {
    return { ok: false, error: `A form can have at most ${FORM_LIMITS.fields} questions` };
  }

  const ids = new Set<string>();
  for (const [i, field] of fields.entries()) {
    const error = fieldError(field) ?? (ids.has(field.id) ? 'has the same id as an earlier question' : null);
    if (error) return { ok: false, error: `Question ${i + 1} ${error}` };
    ids.add(field.id);
  }

  const checked = fields as Field[];
  for (const protectedField of PROTECTED_FIELDS) {
    const found = checked.filter((field) => field.fixed === protectedField.fixed);
    const name = protectedField.title;
    if (found.length === 0) return { ok: false, error: `The form must keep its ${name} question` };
    if (found.length > 1) return { ok: false, error: `Only one question can be the ${name} question` };
    const [field] = found;
    if (field.id !== protectedField.id || field.type !== protectedField.type || !field.required) {
      return { ok: false, error: `The ${name} question must keep its id, type and Required setting` };
    }
  }
  return { ok: true, form: { title, description, fields: checked } };
}

function fieldError(field: unknown): string | null {
  if (!isRecord(field)) return 'must be an object';
  const unknownKey = Object.keys(field).find((key) => !FIELD_KEYS.has(key));
  if (unknownKey !== undefined) return `has an unknown setting "${unknownKey}"`;
  if (typeof field.id !== 'string' || !FIELD_ID_PATTERN.test(field.id)) {
    return 'needs an id of up to 64 letters, digits, - or _, starting with a letter or digit';
  }
  if (!FIELD_TYPES.includes(field.type as FieldType)) return 'has an unknown type';
  if (!isText(field.title, 1, FORM_LIMITS.questionTitle)) {
    return `needs a title of 1 to ${FORM_LIMITS.questionTitle} characters`;
  }
  if (!isText(field.description, 0, FORM_LIMITS.description)) {
    return `needs a description of at most ${FORM_LIMITS.description} characters`;
  }
  if (typeof field.required !== 'boolean') return 'needs Required set to true or false';
  if (field.fixed !== undefined && !FIXED_FIELDS.includes(field.fixed as FixedField)) {
    return 'is marked as an unknown protected field';
  }
  const isChoice = CHOICE_TYPES.includes(field.type as FieldType);
  if (!isChoice && field.options !== undefined) return 'has options, but only choice questions can';
  const optionsProblem = isChoice ? optionsError(field.options) : null;
  if (optionsProblem) return optionsProblem;
  // Every text in the question is a string by now.
  const texts = [field.title, field.description, ...((field.options as string[] | undefined) ?? [])] as string[];
  return texts.some((text) => UNSTORABLE_TEXT.test(text)) ? UNSTORABLE : null;
}

function optionsError(options: unknown): string | null {
  if (!Array.isArray(options) || options.length === 0) return 'needs at least one option';
  if (options.length > FORM_LIMITS.options) return `can have at most ${FORM_LIMITS.options} options`;
  const wellFormed = (option: unknown) =>
    isText(option, 1, FORM_LIMITS.optionText) && option === option.trim();
  // every() skips holes, so check a copy: it turns a hole in an in-memory list (the builder checks
  // before saving) into undefined, which is refused, as it would be once saved as JSON null.
  if (![...options].every(wellFormed)) {
    return `needs options of 1 to ${FORM_LIMITS.optionText} characters, without spaces at either end`;
  }
  if (new Set(options).size !== options.length) return 'has the same option twice';
  return null;
}

// -------------------------------------------------------------------------------------- the answers

export type AnswersValidation =
  | { ok: true; answers: Answers }
  | { ok: false; formError: string | null; errors: Record<string, string> };

const REQUIRED = 'This question is required';

/**
 * Checks an applicant's untrusted answers against the form they were given. Problems are keyed by
 * field id so the page can show each next to its question; formError is for the payload as a whole.
 * Accepted answers come back trimmed, with the email in lower case, the phone as 03XXXXXXXXX,
 * checkbox choices in the form's option order, and unanswered optional questions left out. Each
 * answer is bounded here; the submit endpoint must still cap the size of the request as a whole.
 */
export function validateAnswers(form: Pick<FormDefinition, 'fields'>, answers: unknown): AnswersValidation {
  if (!isRecord(answers)) {
    return { ok: false, formError: 'Answers must be an object keyed by question id', errors: {} };
  }
  const ids = new Set(form.fields.map((field) => field.id));
  const formError = Object.keys(answers).some((id) => !ids.has(id))
    ? 'Answers include a question this form does not have'
    : null;

  const accepted: [string, string | string[]][] = [];
  const errors: [string, string][] = [];
  for (const field of form.fields) {
    // Own properties only, so a field id like "constructor" can't read from Object.prototype.
    const result = checkAnswer(field, Object.hasOwn(answers, field.id) ? answers[field.id] : undefined);
    if ('error' in result) errors.push([field.id, result.error]);
    else if (result.value !== undefined) accepted.push([field.id, result.value]);
  }
  if (formError !== null || errors.length > 0) {
    return { ok: false, formError, errors: Object.fromEntries(errors) };
  }
  return { ok: true, answers: Object.fromEntries(accepted) };
}

type Checked = { value?: string | string[] } | { error: string };

function checkAnswer(field: Field, value: unknown): Checked {
  if (isBlank(field, value)) return field.required ? { error: REQUIRED } : {};
  const options = field.options ?? [];
  switch (field.type) {
    case 'checkbox':
      // The length is checked first, so an oversized list is refused before it is scanned. No form has
      // more options than the cap, and repeats are dropped below. Copying the list turns any hole in
      // an in-memory array (the preview passes them unserialised) into undefined, which is refused.
      if (
        !Array.isArray(value) ||
        value.length > FORM_LIMITS.options ||
        ![...value].every((choice) => typeof choice === 'string' && options.includes(choice))
      ) {
        return { error: 'Choose from the options' };
      }
      return { value: options.filter((option) => value.includes(option)) };
    case 'radio':
    case 'dropdown':
      return typeof value === 'string' && options.includes(value) ? { value } : { error: 'Choose one of the options' };
    case 'short_text':
    case 'paragraph':
      return checkText(field, value);
  }
}

function checkText(field: Field, value: unknown): Checked {
  if (typeof value !== 'string') return { error: 'Answer must be text' };
  const text = value.trim();
  const max = field.type === 'paragraph' ? FORM_LIMITS.longAnswer : FORM_LIMITS.shortAnswer;
  if (text.length > max) return { error: `Use at most ${max} characters` };
  if (UNSTORABLE_TEXT.test(text)) return { error: `This answer ${UNSTORABLE}` };
  if (field.fixed === 'giki_email') {
    const email = normalizeGikiEmail(text);
    return email ? { value: email } : { error: `Enter your GIKI email, like u2023123@${GIKI_EMAIL_DOMAIN}` };
  }
  if (field.fixed === 'phone') {
    const phone = normalizePakistaniMobile(text);
    return phone ? { value: phone } : { error: 'Enter a Pakistani mobile number, like 03001234567' };
  }
  return { value: text };
}

/**
 * An unanswered question: no value, or an empty value of the question's own shape (no choices for a
 * checkbox, blank text for the rest). An empty value of the wrong shape is an answer, and is refused
 * by the type check.
 */
function isBlank(field: Field, value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return field.type === 'checkbox'
    ? Array.isArray(value) && value.length === 0
    : typeof value === 'string' && value.trim() === '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max;
}
