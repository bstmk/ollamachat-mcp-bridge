'use strict';

// This function runs in the active Chrome tab. All caller input is data.
function selectSurveyOption(title, label) {
  const swagbucks = location.hostname === 'www.prsrvy.com';
  const supportedSurvey = /(^|\.)qualtrics\.com$/.test(location.hostname) || swagbucks;
  if (location.protocol !== 'https:' || !supportedSurvey || document.title !== title) return 'wrong_page';

  const normalize = (text) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  const exact = normalize(label);
  const selector = swagbucks ? 'input[type="radio"], main input[type="checkbox"]' : 'input[type="radio"]';
  const inputs = [...document.querySelectorAll(selector)];
  const find = (name) => inputs.flatMap((input) => {
    const element = [...input.labels].find((label) => {
      if (label.getAttribute('aria-hidden') === 'true' || normalize(label.textContent) !== name) return false;
      const rect = label.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    return element ? [{ input, element }] : [];
  });
  let options = find(exact);
  if (!options.length && swagbucks) {
    const plain = exact.replace(/[.!]$/, '').trim()
      .replace(/^(?:"([^"]+)"|“([^”]+)”)$/, (_match, straight, curly) => straight || curly)
      .replace(/[.!]$/, '').trim();
    if (plain && plain !== exact) options = find(plain);
  }
  if (options.length !== 1 || options[0].input.matches(':disabled')) return 'unavailable';
  const { input: option, element } = options[0];
  const checkbox = option.type === 'checkbox';
  if (option.checked) return checkbox ? 'checkbox_already_selected' : 'already_selected';
  if (swagbucks) element.scrollIntoView({ block: 'center', behavior: 'instant' });
  const rect = element.getBoundingClientRect();
  if (!element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) return 'unavailable';
  option.click();
  return option.isConnected && option.checked ? (checkbox ? 'checkbox_selected' : 'selected') : 'unconfirmed';
}

const driver = `
function run(argv) {
  const chrome = Application('com.google.Chrome');
  if (!chrome.running()) return 'wrong_page';
  const windows = chrome.windows();
  if (windows.length !== 1) return 'wrong_page';
  const tab = windows[0].activeTab;
  const title = tab.title();
  if (title !== argv[0] && title + ' - Google Chrome' !== argv[0]) return 'wrong_page';
  return tab.execute({javascript: '(' + argv[2] + ')(' + JSON.stringify(title) + ',' + JSON.stringify(argv[1]) + ')'});
}`;

function runChromePage(runFile, title, argument, script) {
  return new Promise((resolve) => {
    runFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', driver, '--', title, argument, script.toString()],
      { timeout: 5000 }, (error, stdout) => resolve(error ? 'unconfirmed' : stdout.trim()));
  });
}

function selectChromeOption(runFile, title, label) {
  return runChromePage(runFile, title, label, selectSurveyOption);
}

function surveyZipField(title) {
  if (location.origin !== 'https://www.prsrvy.com' || document.title !== title) return null;
  const visible = (element) => element.getClientRects().length && getComputedStyle(element).visibility === 'visible';
  const fields = [...document.querySelectorAll('main input[type="text"]')].filter(visible);
  if (fields.length !== 1) return null;
  const [field] = fields;
  if (field.inputMode !== 'numeric' || field.maxLength !== 5 || field.matches(':disabled, [readonly]')) return null;
  const headings = [...field.closest('main').querySelectorAll('h1,h2,h3,h4,legend,[role="heading"]')].filter(visible);
  return headings.length === 1 && /^what is your zip code\??$/i.test(headings[0].innerText.trim()) ? field : null;
}

function runSurveyZip(runFile, title, zip) {
  const script = `function(title, zip) {
    const findField = ${surveyZipField.toString()};
    const field = findField(title);
    if (!field || !/^\\d{5}$/.test(zip)) return 'wrong_page';
    if (field.value === zip && field.validity.valid) return 'entered';
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, zip);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    const current = findField(title);
    return current?.value === zip && current.validity.valid ? 'entered' : 'unconfirmed';
  }`;
  return runChromePage(runFile, title, zip, script);
}

function surveyContinue(title, operation, findZipField) {
  if (location.origin !== 'https://www.prsrvy.com' || document.title !== title) return 'wrong_page';
  const confirmedLabel = operation.startsWith('confirm:') ? operation.slice('confirm:'.length) : null;
  const buttons = [...document.querySelectorAll('button')].filter((button) =>
    /^continue$/i.test(button.innerText.trim()) && button.getClientRects().length &&
    getComputedStyle(button).visibility === 'visible');
  if (buttons.length !== 1) return 'unavailable';
  const button = buttons[0];
  const disabled = button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true';
  const rect = button.getBoundingClientRect();
  if (operation === 'locate') {
    return `${disabled ? 'disabled' : 'enabled'}_${rect.top >= innerHeight ? 'below' : 'on_page'}`;
  }
  if (operation !== 'click' && confirmedLabel === null) return 'unavailable';
  const checked = 'main input[type="radio"]:checked, main input[type="checkbox"]:checked';
  if (!document.querySelector(checked)) {
    const field = confirmedLabel === null && findZipField(title);
    if (!field || !/^\d{5}$/.test(field.value) || !field.validity.valid) return 'answer_required';
  }
  if (confirmedLabel !== null) {
    const matches = [...document.querySelectorAll(checked)].filter((input) => [...input.labels].some((label) =>
      JSON.stringify(label.innerText.trim()) === confirmedLabel));
    if (matches.length !== 1) return 'selection_changed';
  }
  if (disabled) return 'disabled';
  button.scrollIntoView({ block: 'center', behavior: 'instant' });
  const target = button.getBoundingClientRect();
  if (!button.contains(document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2))) return 'unavailable';
  button.click();
  return 'clicked';
}

function runSurveyContinue(runFile, title, operation, confirmedLabel, expectedPage) {
  if (!expectedPage) {
    const script = `(title, operation) => (${surveyContinue.toString()})(title, operation, ${surveyZipField.toString()})`;
    return runChromePage(runFile, title, operation, script);
  }
  const script = `function(title, argument) {
    const { page, label } = JSON.parse(argument.slice('confirm:'.length));
    if ((${readSurveyQuestion.toString()})(title) !== JSON.stringify(page)) return 'selection_changed';
    return (${surveyContinue.toString()})(title, label ? 'confirm:' + label : 'click', ${surveyZipField.toString()});
  }`;
  return runChromePage(runFile, title, 'confirm:' + JSON.stringify({ page: expectedPage, label: confirmedLabel }), script);
}

function readSurveyQuestion(title) {
  if (location.origin !== 'https://www.prsrvy.com' || document.title !== title) return 'wrong_page';
  const visible = (element) => element.getClientRects().length && getComputedStyle(element).visibility === 'visible';
  const options = [...document.querySelectorAll('main input[type="radio"], main input[type="checkbox"]')]
    .filter((input) => !input.matches(':disabled'));
  if (!options.length) {
    const fields = [...document.querySelectorAll('main input[type="text"], main textarea')]
      .filter((input) => !input.matches(':disabled, [readonly]') && visible(input));
    if (fields.length !== 1) return 'unavailable';
    const headings = [...fields[0].closest('main').querySelectorAll('h1,h2,h3,h4,legend,[role="heading"]')]
      .filter(visible).map((element) => element.innerText.trim()).filter(Boolean);
    return headings.length === 1 && headings[0].length <= 500
      ? JSON.stringify({ question: headings[0], textEntry: true }) : 'unavailable';
  }
  const groups = new Set(options.map((input) => input.closest('main')));
  if (groups.size !== 1 || new Set(options.map((input) => input.type)).size !== 1) return 'unavailable';
  const [group] = groups;
  const headings = [...group.querySelectorAll('h1,h2,h3,h4,legend,[role="heading"]')]
    .filter(visible).map((element) => element.innerText.trim()).filter(Boolean);
  if (headings.length !== 1 || headings[0].length > 500) return 'unavailable';
  const choices = options.map((input) => [...input.labels]
    .find((label) => label.getAttribute('aria-hidden') !== 'true' && visible(label))?.innerText.trim());
  if (choices.length > 64 || choices.some((choice) => !choice || choice.length > 240)) return 'unavailable';
  return JSON.stringify({ question: headings[0], choices, ...(options[0].type === 'checkbox' ? { multiple: true } : {}) });
}

async function runSurveyQuestion(runFile, title) {
  const result = await runChromePage(runFile, title, 'question', readSurveyQuestion);
  try { return JSON.parse(result); } catch { return null; }
}

function runSurveyAnswer(runFile, title, page, label) {
  const script = `function(title, input) {
    const { page, label } = JSON.parse(input);
    if ((${readSurveyQuestion.toString()})(title) !== JSON.stringify(page)) return 'question_changed';
    return (${selectSurveyOption.toString()})(title, label);
  }`;
  return runChromePage(runFile, title, JSON.stringify({ page, label }), script);
}

module.exports = { selectChromeOption, runSurveyContinue, runSurveyQuestion, runSurveyAnswer, runSurveyZip };
