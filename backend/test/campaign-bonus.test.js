import assert from 'node:assert/strict';
import test from 'node:test';
import { areaForCampaignSale } from '../src/controllers/commerce-sales.js';

test('aksiya bonusi uchun sotilgan maydon birlik bo‘yicha hisoblanadi', () => {
  assert.equal(areaForCampaignSale({ unit: 'dona', width: 2, length: 3 }, 2), 12);
  assert.equal(areaForCampaignSale({ unit: 'metr', width: 1.5 }, 4), 6);
  assert.equal(areaForCampaignSale({ unit: 'm2' }, 2.25), 2.25);
  assert.equal(areaForCampaignSale({ unit: 'dona', width: 2 }, 1), 0);
});
