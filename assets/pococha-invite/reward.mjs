const campaignStartsAt = Date.parse('2026-12-15T00:00:00+09:00');
const campaignEndsAt = Date.parse('2027-01-15T00:00:00+09:00');

export function updateInvitationReward(root, now = Date.now()) {
  const inCampaign = now >= campaignStartsAt && now < campaignEndsAt;
  const amount = inCampaign ? '4,000' : '2,000';
  for (const badge of root.querySelectorAll('[data-invite-campaign]')) {
    badge.hidden = !inCampaign;
  }
  for (const value of root.querySelectorAll('[data-invite-reward]')) {
    value.textContent = amount;
  }

  for (const link of root.querySelectorAll('[data-invite-reward-details]')) {
    link.href = inCampaign
      ? 'https://www.pococha.com/ja-jp/lp/referral-cp'
      : 'https://pococha-jp.pococha.com/hc/ja/articles/64539476161945';
    link.setAttribute('aria-label', `${amount}コイン特典の詳細`);
  }
}
