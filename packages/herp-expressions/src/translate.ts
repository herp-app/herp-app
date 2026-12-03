/**
 * @file Pure translation templating, shared by the frontend `t()` and the
 * expression resolver's `translate` handling.
 *
 * Supports (all client/server identical, no I/O):
 *   - `{{r(key,value)}}` inline replacement tuples
 *   - `{{t(text)}}`       nested translation, replaced with a `$tN$` token
 *   - key lookup in `translations` (falls back to the source text)
 *   - `{{d(cond >> out; … ; >> default)}}` conditional/plural selection,
 *      operators `= != > < >= <=`, compared against the replacement values
 *   - final substitution of every replacement key found in the output
 *
 * `onMissingKey` is invoked when a (sub)string has no entry in `translations`,
 * so a caller (the frontend) can register/report the missing key. The pure
 * result is unaffected by whether the callback is provided.
 */
export function translateText(
  textId: string | null | undefined,
  replace: Record<string, unknown> = {},
  translations: Record<string, string> = {},
  onMissingKey?: (key: string) => void,
): string {
  if (textId === undefined || textId === null) return '';
  if (typeof textId !== 'string') textId = String(textId);

  let textToTranslate = textId;
  const replacements: Record<string, unknown> = { ...replace };

  // Each templating pass is guarded by a plain substring check: this runs per
  // label, per cell, per render in the frontend, and almost every text is a
  // plain key — for those the regex passes were the whole cost.
  const hasR = textId.includes('{{r(');
  const hasT = textId.includes('{{t(');

  // {{r(key,value)}} → replacement tuples
  if (hasR) textId.match(/(\{\{r\()(.*?)(\)\}\})/g)?.forEach((match) => {
    const subText = match.replace('{{r(', '').replace(')}}', '');
    const [replaceKey, replaceValue] = subText.split(',');
    if (replaceKey && replaceValue) {
      replacements[replaceKey.trim()] = replaceValue.trim();
    }
    textToTranslate = textToTranslate.replace('{{r(' + subText + ')}}', '');
  });

  // {{t(text)}} → nested translation, swapped for a token
  if (hasT) textId.match(/(\{\{t\()(.*?)(\)\}\})/g)?.forEach((match, key) => {
    const subText = match.replace('{{t(', '').replace(')}}', '');
    replacements['$t' + key + '$'] = translateText(subText, undefined, translations, onMissingKey);
    textToTranslate = textToTranslate.replace('{{t(' + subText + ')}}', '$t' + key + '$');
  });

  let output = textToTranslate.trim();

  if (Object.prototype.hasOwnProperty.call(translations, output)) {
    output = translations[output];
  } else if (output) {
    onMissingKey?.(output);
  }

  // {{d(cond >> out; … ; >> default)}} → conditional / plural
  if (output.includes('{{d(')) output.match(/(\{\{d\()(.*?)(\)\}\})/g)?.forEach((match) => {
    const subText = match.replace('{{d(', '').replace(')}}', '');
    const cleanText = subText.replace(/\s{2,}/g, ' ');

    let dependentString = '';
    const conditions = cleanText.split(';');
    if (!conditions) return;

    // last `>> x` is the default
    const lastCondition = conditions[conditions.length - 1].trim().split('>>');
    if (lastCondition.length === 2) {
      dependentString = lastCondition[1].trim();
    }

    for (const condition of conditions) {
      const logicalParts = condition.split('>>');
      if (logicalParts.length !== 2) continue;

      const fragments = logicalParts[0].trim().split(' ');
      if (fragments.length === 3) {
        const [replaceMatcher, operator, value] = fragments;
        const translation = logicalParts[1].trim();
        const valueToReplace = replacements[replaceMatcher];
        if (valueToReplace) {
          const conditionValue = typeof valueToReplace === 'number' ? Number(value) : String(value);
          if (operator === '=' && valueToReplace === conditionValue) dependentString = translation;
          if (operator === '!=' && valueToReplace !== conditionValue) dependentString = translation;
          if (operator === '>' && valueToReplace > conditionValue) dependentString = translation;
          if (operator === '<' && valueToReplace < conditionValue) dependentString = translation;
          if (operator === '>=' && valueToReplace >= conditionValue) dependentString = translation;
          if (operator === '<=' && valueToReplace <= conditionValue) dependentString = translation;
        }
      }
    }

    output = output.replace('{{d(' + subText + ')}}', dependentString);
  });

  for (const matcher in replacements) {
    // A function replacer: a value holding `$&`, `$'` or `$$` goes in as it is, not as a pattern.
    const value = String(replacements[matcher]);
    output = output.replace(matcher, () => value);
  }
  return output;
}
