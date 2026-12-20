import { describe, expect, it } from 'vitest';
import {
  FORM_LIMITS,
  GIKI_EMAIL_DOMAIN,
  PROTECTED_FIELDS,
  normalizeGikiEmail,
  normalizePakistaniMobile,
  validateAnswers,
  validateForm,
  type Field,
  type FormDefinition,
} from '../../supabase/functions/_shared/formSchema.ts';

// Spelled out rather than built from GIKI_EMAIL_DOMAIN, so a typo in the constant fails the tests.
const EMAIL = 'u2023123@giki.edu.pk';

const custom: Field[] = [
  { id: 'why', type: 'paragraph', title: 'Why Microsoft Club?', description: '', required: true },
  { id: 'github', type: 'short_text', title: 'GitHub link', description: 'Optional', required: false },
  { id: 'team', type: 'radio', title: 'First preference', description: '', required: true, options: ['Dev', 'Marketing', 'L&D'] },
  { id: 'tools', type: 'checkbox', title: 'Tools you use', description: '', required: false, options: ['Figma', 'Git', 'Canva'] },
  { id: 'hours', type: 'dropdown', title: 'Hours per week', description: '', required: true, options: ['1-3', '4-6', '7+'] },
];

/** A fresh copy each time, so a test can change it without affecting the others. */
function sampleForm(): FormDefinition {
  return structuredClone({
    title: 'Fall 2027 inductions',
    description: 'Apply to join Microsoft Club GIKI.',
    fields: [...PROTECTED_FIELDS, ...custom],
  });
}

const goodAnswers = {
  full_name: 'Ayesha Khan',
  giki_email: EMAIL,
  phone: '03001234567',
  department: 'Computer Science',
  why: 'I like building things with others.',
  team: 'Dev',
  hours: '4-6',
};

describe('the field model', () => {
  it('has the four required protected fields, each with its marker as its id', () => {
    expect(PROTECTED_FIELDS.map((field) => [field.id, field.fixed, field.type, field.required])).toEqual([
      ['full_name', 'full_name', 'short_text', true],
      ['giki_email', 'giki_email', 'short_text', true],
      ['phone', 'phone', 'short_text', true],
      ['department', 'department', 'short_text', true],
    ]);
  });
});

describe('validateForm', () => {
  it('accepts a form with every question type', () => {
    expect(validateForm(sampleForm())).toEqual({ ok: true, form: sampleForm() });
  });

  it('accepts a new draft with only the protected fields', () => {
    expect(validateForm({ title: 'Draft', description: '', fields: structuredClone(PROTECTED_FIELDS) }).ok).toBe(true);
  });

  it('lets admins rename, describe and move the protected fields', () => {
    const form = sampleForm();
    form.fields[0] = { ...form.fields[0], title: 'Your name', description: 'As on your student card' };
    form.fields.reverse();
    expect(validateForm(form).ok).toBe(true);
  });

  type Change = (form: FormDefinition & Record<string, unknown>) => void;
  // Loosely typed, so a case can put in the wrong values the check must refuse.
  const fieldAt = (form: FormDefinition, i: number) => form.fields[i] as unknown as Record<string, unknown>;

  it.each<[string, Change, string]>([
    ['a blank form title', (f) => { f.title = '  '; }, 'The form title must be 1 to 200 characters'],
    ['a missing description', (f) => { delete (f as Partial<FormDefinition>).description; }, 'The form description must be at most 2000 characters'],
    ['no list of questions', (f) => { f.fields = {} as Field[]; }, 'A form needs a list of questions'],
    ['a question that is not an object', (f) => { f.fields[4] = 'why' as unknown as Field; }, 'Question 5 must be an object'],
    ['an unknown setting', (f) => { fieldAt(f, 4).maxLength = 10; }, 'Question 5 has an unknown setting "maxLength"'],
    ['a missing id', (f) => { fieldAt(f, 4).id = ''; }, 'Question 5 needs an id of up to 64 letters, digits, - or _, starting with a letter or digit'],
    ['an id that could reach Object.prototype', (f) => { fieldAt(f, 4).id = '__proto__'; }, 'Question 5 needs an id of up to 64 letters, digits, - or _, starting with a letter or digit'],
    ['a repeated id', (f) => { fieldAt(f, 5).id = 'why'; }, 'Question 6 has the same id as an earlier question'],
    ['an unknown type', (f) => { fieldAt(f, 4).type = 'date'; }, 'Question 5 has an unknown type'],
    ['a blank question title', (f) => { fieldAt(f, 4).title = ''; }, 'Question 5 needs a title of 1 to 300 characters'],
    ['a missing question description', (f) => { delete fieldAt(f, 4).description; }, 'Question 5 needs a description of at most 2000 characters'],
    ['Required that is not true or false', (f) => { fieldAt(f, 4).required = 'yes'; }, 'Question 5 needs Required set to true or false'],
    ['an unknown protected marker', (f) => { fieldAt(f, 4).fixed = 'batch'; }, 'Question 5 is marked as an unknown protected field'],
    ['options on a text question', (f) => { fieldAt(f, 4).options = ['a']; }, 'Question 5 has options, but only choice questions can'],
    ['a choice question without options', (f) => { delete fieldAt(f, 6).options; }, 'Question 7 needs at least one option'],
    ['a choice question with no options', (f) => { fieldAt(f, 6).options = []; }, 'Question 7 needs at least one option'],
    ['a blank option', (f) => { fieldAt(f, 6).options = ['Dev', ' ']; }, 'Question 7 needs options of 1 to 200 characters, without spaces at either end'],
    ['an option with spaces at the end', (f) => { fieldAt(f, 6).options = ['Dev ']; }, 'Question 7 needs options of 1 to 200 characters, without spaces at either end'],
    // JSON has no holes, but the builder checks its own in-memory list before saving.
    ['an option list with a hole', (f) => { fieldAt(f, 6).options = ['Dev', , 'L&D']; }, 'Question 7 needs options of 1 to 200 characters, without spaces at either end'],
    ['an option list that is only a hole', (f) => { fieldAt(f, 6).options = new Array(1); }, 'Question 7 needs options of 1 to 200 characters, without spaces at either end'],
    ['the same option twice', (f) => { fieldAt(f, 6).options = ['Dev', 'Dev']; }, 'Question 7 has the same option twice'],
    ['a deleted protected field', (f) => { f.fields.splice(2, 1); }, 'The form must keep its Phone question'],
    ['a second email field', (f) => { fieldAt(f, 5).fixed = 'giki_email'; }, 'Only one question can be the GIKI email question'],
    ['a protected field with a new id', (f) => { fieldAt(f, 0).id = 'name'; }, 'The Full name question must keep its id, type and Required setting'],
    ['a protected field with a new type', (f) => { fieldAt(f, 3).type = 'paragraph'; }, 'The Department question must keep its id, type and Required setting'],
    ['an optional protected field', (f) => { fieldAt(f, 1).required = false; }, 'The GIKI email question must keep its id, type and Required setting'],
    // PostgreSQL can't store a NUL character, or an unpaired surrogate in jsonb.
    ['a NUL character in the form title', (f) => { f.title = 'Fall\u0000 2027'; }, "The form title or description has characters that can't be saved"],
    ['an unpaired surrogate in the form description', (f) => { f.description = 'Apply \uD83D'; }, "The form title or description has characters that can't be saved"],
    ['a NUL character in a question title', (f) => { fieldAt(f, 4).title = 'Why\u0000'; }, "Question 5 has characters that can't be saved"],
    ['an unpaired surrogate in a question description', (f) => { fieldAt(f, 4).description = '\uDE00 then text'; }, "Question 5 has characters that can't be saved"],
    ['an unpaired surrogate in an option', (f) => { fieldAt(f, 6).options = ['Dev', 'Mark\uD800eting']; }, "Question 7 has characters that can't be saved"],
    ['a NUL character in a protected field title', (f) => { fieldAt(f, 0).title = 'Name\u0000'; }, "Question 1 has characters that can't be saved"],
  ])('rejects %s', (_name, change, error) => {
    const form = sampleForm() as FormDefinition & Record<string, unknown>;
    change(form);
    expect(validateForm(form)).toEqual({ ok: false, error });
  });

  it('accepts emoji and other characters outside the basic plane', () => {
    const form = sampleForm();
    form.title = 'Fall 2027 inductions \u{1F680}'; // rocket
    form.fields[6].options = ['Dev \u{1F4BB}', 'Marketing', 'L&D']; // laptop
    expect(validateForm(form)).toEqual({ ok: true, form });
  });

  it('rejects anything but an object', () => {
    for (const input of [null, [], 'form', 3]) {
      expect(validateForm(input)).toEqual({ ok: false, error: 'A form must be an object' });
    }
  });

  it('caps the number of questions and options', () => {
    const tooMany = sampleForm();
    tooMany.fields.push(...Array.from({ length: FORM_LIMITS.fields }, (_, i) => ({ ...custom[1], id: `q${i}` })));
    expect(validateForm(tooMany)).toEqual({ ok: false, error: 'A form can have at most 100 questions' });

    const tooManyOptions = sampleForm();
    tooManyOptions.fields[6].options = Array.from({ length: FORM_LIMITS.options + 1 }, (_, i) => `Option ${i}`);
    expect(validateForm(tooManyOptions)).toEqual({ ok: false, error: 'Question 7 can have at most 50 options' });
  });
});

describe('validateAnswers', () => {
  it('accepts complete answers, trimmed, and leaves out unanswered optional questions', () => {
    expect(validateAnswers(sampleForm(), { ...goodAnswers, full_name: '  Ayesha Khan ', github: '', tools: [] })).toEqual({
      ok: true,
      answers: goodAnswers,
    });
  });

  it("keeps checkbox choices once each, in the form's option order", () => {
    const result = validateAnswers(sampleForm(), { ...goodAnswers, tools: ['Canva', 'Figma', 'Canva'] });
    expect(result).toEqual({ ok: true, answers: { ...goodAnswers, tools: ['Figma', 'Canva'] } });
  });

  it('matches answers by field id, so renaming and moving questions changes nothing', () => {
    const form = sampleForm();
    form.fields.reverse();
    form.fields[0] = { ...form.fields[0], title: 'How many hours a week?' };
    expect(validateAnswers(form, goodAnswers).ok).toBe(true);
  });

  it.each<[string, unknown, unknown]>([
    ['no value', undefined, undefined],
    ['null', null, null],
    ['empty text and no choices', '', []],
    ['blank text and no choices', '   ', []],
  ])('treats %s as unanswered for every required question', (_name, blankText, noChoices) => {
    const answers = Object.fromEntries(
      sampleForm().fields.map((field) => [field.id, field.type === 'checkbox' ? noChoices : blankText]),
    );
    expect(validateAnswers(sampleForm(), answers)).toEqual({
      ok: false,
      formError: null,
      errors: {
        full_name: 'This question is required',
        giki_email: 'This question is required',
        phone: 'This question is required',
        department: 'This question is required',
        why: 'This question is required',
        team: 'This question is required',
        hours: 'This question is required',
      },
    });
  });

  it.each([null, [], 'answers', 42])('rejects a payload that is %j', (payload) => {
    expect(validateAnswers(sampleForm(), payload)).toEqual({
      ok: false,
      formError: 'Answers must be an object keyed by question id',
      errors: {},
    });
  });

  it('rejects an answer to a question the form does not have', () => {
    expect(validateAnswers(sampleForm(), { ...goodAnswers, motto: 'hi' })).toEqual({
      ok: false,
      formError: 'Answers include a question this form does not have',
      errors: {},
    });
  });

  it.each<[string, Record<string, unknown>, Record<string, string>]>([
    ['text that is not a string', { why: 42 }, { why: 'Answer must be text' }],
    ['a choice outside the options', { team: 'Design' }, { team: 'Choose one of the options' }],
    ['a radio answer given as a list', { team: ['Dev'] }, { team: 'Choose one of the options' }],
    ['a dropdown answer outside the options', { hours: '10+' }, { hours: 'Choose one of the options' }],
    ['a choice that only differs in spacing', { hours: ' 4-6' }, { hours: 'Choose one of the options' }],
    ['checkboxes given as text', { tools: 'Figma' }, { tools: 'Choose from the options' }],
    ['a checkbox outside the options', { tools: ['Figma', 'Photoshop'] }, { tools: 'Choose from the options' }],
    ['a short answer that is too long', { github: 'x'.repeat(FORM_LIMITS.shortAnswer + 1) }, { github: 'Use at most 300 characters' }],
    ['a long answer that is too long', { why: 'x'.repeat(FORM_LIMITS.longAnswer + 1) }, { why: 'Use at most 5000 characters' }],
    ['an email that is not a GIKI email', { giki_email: 'ayesha@gmail.com' }, { giki_email: `Enter your GIKI email, like ${EMAIL}` }],
    ['a phone number that is not a mobile number', { phone: '0511234567' }, { phone: 'Enter a Pakistani mobile number, like 03001234567' }],
    // An empty value of the wrong shape is an answer, not a blank, even for an optional question.
    ['an empty list for an optional text question', { github: [] }, { github: 'Answer must be text' }],
    ['empty text for an optional checkbox question', { tools: '' }, { tools: 'Choose from the options' }],
    ['an empty list for a radio question', { team: [] }, { team: 'Choose one of the options' }],
    // PostgreSQL can't store these in jsonb.
    ['a NUL character in a text answer', { why: 'I like\u0000 building' }, { why: "This answer has characters that can't be saved" }],
    ['an unpaired surrogate in a text answer', { full_name: 'Ayesha \uD800' }, { full_name: "This answer has characters that can't be saved" }],
  ])('rejects %s', (_name, change, errors) => {
    expect(validateAnswers(sampleForm(), { ...goodAnswers, ...change })).toEqual({ ok: false, formError: null, errors });
  });

  it('reports every problem at once', () => {
    const result = validateAnswers(sampleForm(), { ...goodAnswers, full_name: '', team: 'Design', extra: 'x' });
    expect(result).toEqual({
      ok: false,
      formError: 'Answers include a question this form does not have',
      errors: { full_name: 'This question is required', team: 'Choose one of the options' },
    });
  });

  it('accepts a long answer that a short answer would refuse', () => {
    const why = 'x'.repeat(FORM_LIMITS.shortAnswer + 1);
    expect(validateAnswers(sampleForm(), { ...goodAnswers, why })).toEqual({ ok: true, answers: { ...goodAnswers, why } });
  });

  it('requires at least one choice for a required checkbox question', () => {
    const form = sampleForm();
    form.fields[7].required = true;
    for (const tools of [undefined, null, []]) {
      expect(validateAnswers(form, { ...goodAnswers, tools })).toEqual({
        ok: false,
        formError: null,
        errors: { tools: 'This question is required' },
      });
    }
    expect(validateAnswers(form, { ...goodAnswers, tools: ['Git'] })).toEqual({ ok: true, answers: { ...goodAnswers, tools: ['Git'] } });
  });

  it('refuses a checkbox list with holes instead of reading it as no choices', () => {
    const form = sampleForm();
    form.fields[7].required = true;
    // JSON has no holes, but the preview hands the browser's own arrays straight to the validator.
    for (const tools of [new Array(1), ['Git', , 'Figma']]) {
      expect(validateAnswers(form, { ...goodAnswers, tools })).toEqual({
        ok: false,
        formError: null,
        errors: { tools: 'Choose from the options' },
      });
    }
  });

  it('caps how many choices a checkbox answer can list, before reading them', () => {
    const repeats = (count: number) => Array<string>(count).fill('Git');
    expect(validateAnswers(sampleForm(), { ...goodAnswers, tools: repeats(FORM_LIMITS.options) })).toEqual({
      ok: true,
      answers: { ...goodAnswers, tools: ['Git'] },
    });
    expect(validateAnswers(sampleForm(), { ...goodAnswers, tools: repeats(FORM_LIMITS.options + 1) })).toEqual({
      ok: false,
      formError: null,
      errors: { tools: 'Choose from the options' },
    });
  });

  it('accepts emoji and other characters outside the basic plane', () => {
    const why = 'Building things \u{1F680} \u{1F469}\u{1F3FD}‍\u{1F4BB}'; // rocket, woman technologist
    expect(validateAnswers(sampleForm(), { ...goodAnswers, why })).toEqual({ ok: true, answers: { ...goodAnswers, why } });
  });

  it('only reads answers the payload itself holds', () => {
    const form: FormDefinition = { title: 'T', description: '', fields: [{ ...custom[1], id: 'constructor' }] };
    expect(validateAnswers(form, {})).toEqual({ ok: true, answers: {} });
  });

  it('stores the email in lower case and the phone as 03XXXXXXXXX', () => {
    const result = validateAnswers(sampleForm(), { ...goodAnswers, giki_email: ` ${EMAIL.toUpperCase()} `, phone: '+92 300-1234567' });
    expect(result).toEqual({ ok: true, answers: goodAnswers });
  });
});

describe('normalizeGikiEmail', () => {
  it.each([EMAIL, EMAIL.toUpperCase(), ` ${EMAIL} `])('accepts %j', (text) => {
    expect(normalizeGikiEmail(text)).toBe(EMAIL);
  });

  it.each([
    `u202312@${GIKI_EMAIL_DOMAIN}`,
    `u20231234@${GIKI_EMAIL_DOMAIN}`,
    `2023123@${GIKI_EMAIL_DOMAIN}`,
    `x2023123@${GIKI_EMAIL_DOMAIN}`,
    `u2023123@${GIKI_EMAIL_DOMAIN}.evil.com`,
    `ayesha.u2023123@${GIKI_EMAIL_DOMAIN}`,
    'u2023123@gik.edu.pk', // the V2 plan's earlier misspelling
    'u2023123@gmail.com',
    'u2023123',
    '',
  ])('refuses %j', (text) => {
    expect(normalizeGikiEmail(text)).toBeNull();
  });
});

describe('normalizePakistaniMobile', () => {
  it.each(['03001234567', '0300-1234567', '0300 123 4567', '+923001234567', '+92 300 1234567', '923001234567'])(
    'accepts %j',
    (text) => {
      expect(normalizePakistaniMobile(text)).toBe('03001234567');
    },
  );

  it.each(['0300123456', '030012345678', '3001234567', '04001234567', '+9203001234567', '0092300123456', '0300.1234567', 'phone', ''])(
    'refuses %j',
    (text) => {
      expect(normalizePakistaniMobile(text)).toBeNull();
    },
  );
});
