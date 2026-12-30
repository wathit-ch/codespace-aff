/**
 * Google Apps Script for Google Sheets -> Cloud Run ai-shorts-pipeline webhook.
 *
 * Expected columns in Sheet (Row 1 = Headers):
 *   Col A (1): Topic
 *   Col B (2): Affiliate URL
 *   Col C (3): Use Veo Hook (TRUE / FALSE)
 *   Col D (4): Status  (change to "Approved" to trigger generation)
 *   Col E (5): Video URL (filled automatically)
 *   Col F (6): Job ID (filled automatically)
 *
 * IMPORTANT:
 * Because UrlFetchApp requires authorization, attach `onApprovedEdit` as an
 * **Installable Trigger** (Triggers -> Add Trigger -> onApprovedEdit -> From spreadsheet -> On edit)
 * rather than relying on a simple `onEdit` trigger.
 */

const CLOUD_RUN_BASE_URL = 'https://YOUR-CLOUD-RUN-SERVICE-URL.a.run.app';
const PIPELINE_API_KEY = ''; // Optional: set if PIPELINE_API_KEY env var is configured on Cloud Run

const COL_TOPIC = 1;
const COL_AFFILIATE_URL = 2;
const COL_USE_VEO_HOOK = 3;
const COL_STATUS = 4;
const COL_VIDEO_URL = 5;
const COL_JOB_ID = 6;

function onApprovedEdit(e) {
  if (!e || !e.range) return;

  const sheet = e.range.getSheet();
  const row = e.range.getRow();
  const col = e.range.getColumn();

  // Only react when Status column is edited to "Approved" (skip header row)
  if (row <= 1 || col !== COL_STATUS) return;
  const newStatus = String(e.value || '').trim();
  if (newStatus !== 'Approved') return;

  const topic = String(sheet.getRange(row, COL_TOPIC).getValue() || '').trim();
  const affiliateUrl = String(sheet.getRange(row, COL_AFFILIATE_URL).getValue() || '').trim();
  const rawUseVeo = sheet.getRange(row, COL_USE_VEO_HOOK).getValue();
  const useVeoHook = rawUseVeo === '' ? true : Boolean(rawUseVeo);

  if (!topic) {
    sheet.getRange(row, COL_STATUS).setValue('Error: Missing Topic');
    return;
  }

  sheet.getRange(row, COL_STATUS).setValue('Processing...');
  SpreadsheetApp.flush();

  const payload = {
    topic: topic,
    useVeoHook: useVeoHook,
  };
  if (affiliateUrl) {
    payload.affiliateUrl = affiliateUrl;
  }

  const headers = {
    'Content-Type': 'application/json',
  };
  if (PIPELINE_API_KEY) {
    headers['x-api-key'] = PIPELINE_API_KEY;
  }

  try {
    const response = UrlFetchApp.fetch(CLOUD_RUN_BASE_URL + '/api/generate', {
      method: 'post',
      headers: headers,
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    const statusCode = response.getResponseCode();
    const bodyText = response.getContentText();

    if (statusCode >= 200 && statusCode < 300) {
      const data = JSON.parse(bodyText);
      sheet.getRange(row, COL_VIDEO_URL).setValue(data.videoUrl || '');
      sheet.getRange(row, COL_JOB_ID).setValue(data.jobId || '');
      sheet.getRange(row, COL_STATUS).setValue('Done');
    } else {
      sheet.getRange(row, COL_STATUS).setValue('Error (' + statusCode + ')');
      sheet.getRange(row, COL_VIDEO_URL).setValue(bodyText.slice(0, 500));
    }
  } catch (err) {
    sheet.getRange(row, COL_STATUS).setValue('Error: ' + err.message);
  }
}
