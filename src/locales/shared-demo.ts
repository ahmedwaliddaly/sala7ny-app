// Text for npm run dev:shared only. It never reaches a build, so it isn't in common.ts.
export const en = {
  'shared.banner': 'Shared demo: every device on this laptop’s Wi-Fi sees the same data.',
  'shared.signin': 'Pick who you want to be. This device keeps its own account. The data is shared.',
  'shared.reset.q': 'Reset the data on every device?',
  'shared.reset.d': 'This removes every change made on all phones and laptops using this demo. New accounts are deleted too.',
  'shared.reset.yes': 'Reset every device',
  'err.sharedOffline': 'Can’t reach the laptop, so nothing was saved. Check that “npm run dev:shared” is running and both devices are on the same Wi-Fi.',
  'err.sharedBusy': 'Other devices were saving at the same time, so this wasn’t saved. Try again.',
  'shared.offline': 'Can’t reach the laptop. Changes won’t be saved until it’s back.',
} as const;

export const ar: Record<keyof typeof en, string> = {
  'shared.banner': 'وضع تجريبي مشترك: كل الأجهزة اللي على واي فاي اللابتوب شايفة نفس البيانات.',
  'shared.signin': 'اختار تدخل بأنهي حساب. كل جهاز له حسابه، والبيانات مشتركة.',
  'shared.reset.q': 'ترجّع البيانات من الأول على كل الأجهزة؟',
  'shared.reset.d': 'ده هيمسح كل التغييرات اللي اتعملت على كل الموبايلات واللابتوبات اللي شغالة على النسخة دي، والحسابات الجديدة كمان.',
  'shared.reset.yes': 'رجّع كل الأجهزة',
  'err.sharedOffline': 'مش قادرين نوصل للابتوب، فمفيش حاجة اتحفظت. اتأكد إن "npm run dev:shared" شغال وإن الجهازين على نفس الواي فاي.',
  'err.sharedBusy': 'أجهزة تانية كانت بتحفظ في نفس الوقت، فده متحفظش. جرّب تاني.',
  'shared.offline': 'مش قادرين نوصل للابتوب. التغييرات مش هتتحفظ لحد ما يرجع.',
};
