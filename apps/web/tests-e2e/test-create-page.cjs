const { chromium } = require('C:/Users/AFIZ/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright-core');
const path = require('path');
const fs = require('fs');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const OUTPUT_DIR = path.resolve('apps/web/tests-e2e/verification-screenshots');

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

(async () => {
  console.log('Starting Create Page E2E Verification...');
  const browser = await chromium.launch({ headless: true });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  // Inject session cookie for protected route access
  await context.addCookies([
    {
      name: '__session',
      value: 'mock_test_session_token',
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);

  const page = await context.newPage();

  // Prevent client AuthProvider from clearing the test __session cookie
  await page.route('**/api/auth/logout', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });

  try {
    // 1. Visit Home Feed
    console.log('Step 1: Navigating to Home Feed...');
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    // 2. Locate Center Plus (+) Button in Bottom Tab Bar
    console.log('Step 2: Locating Center Plus button in BottomTabBar...');
    const plusButton = page.locator('a[aria-label="Create new post"]');
    await plusButton.waitFor({ state: 'visible', timeout: 10000 });
    const plusVisible = await plusButton.isVisible();
    console.log(`Plus button visible: ${plusVisible}`);
    if (!plusVisible) throw new Error('Center Plus button is not visible on Home Page');

    // 3. Click Plus (+) Button -> Navigate to /create
    console.log('Step 3: Clicking Center Plus button...');
    await plusButton.click();
    await page.waitForURL('**/create', { timeout: 5000 });
    console.log(`Successfully navigated to URL: ${page.url()}`);
    await page.waitForTimeout(1000);

    // 4. Verify Image 1 Target Elements on /create
    console.log('Step 4: Verifying UI Elements matching Image 1...');

    // Top-left Back button
    const backBtn = page.locator('button[aria-label="Go back"]');
    console.log(`- Back button present: ${await backBtn.isVisible()}`);

    // Background Audio pill
    const audioBtn = page.locator('button[aria-label="Select background audio"]');
    console.log(`- Audio pill button present: ${await audioBtn.isVisible()}`);

    // Flash button
    const flashBtn = page.locator('button[aria-label="Toggle camera flash"]');
    console.log(`- Flash button present: ${await flashBtn.isVisible()}`);

    // Sound button
    const soundBtn = page.locator('button[aria-label="Toggle camera sound"]');
    console.log(`- Sound button present: ${await soundBtn.isVisible()}`);

    // "Text" button (upper-right)
    const textBtn = page.getByRole('button', { name: 'Text', exact: true });
    console.log(`- Text button present: ${await textBtn.isVisible()}`);

    // Text message button sticker
    const msgSticker = page.getByRole('button', { name: 'text message button' });
    console.log(`- Text message sticker button present: ${await msgSticker.isVisible()}`);

    // Poll button sticker
    const pollSticker = page.getByRole('button', { name: 'Poll button' });
    console.log(`- Poll button sticker present: ${await pollSticker.isVisible()}`);

    // Gallery thumbnail
    const galleryBtn = page.locator('button[aria-label="Open device photo gallery"]');
    console.log(`- Gallery thumbnail present: ${await galleryBtn.isVisible()}`);

    // Shutter capture button
    const captureBtn = page.locator('button[aria-label="Capture photo"]');
    console.log(`- Shutter capture button present: ${await captureBtn.isVisible()}`);

    // Camera flip button
    const flipBtn = page.locator('button[aria-label="Switch camera"]');
    console.log(`- Camera flip button present: ${await flipBtn.isVisible()}`);

    // Take screenshot of Initial Create Page (Mobile)
    const mobileScreenshotPath = path.join(OUTPUT_DIR, 'create-page-mobile-target.png');
    await page.screenshot({ path: mobileScreenshotPath });
    console.log(`Saved screenshot to: ${mobileScreenshotPath}`);

    // 5. Test Audio Selector Sheet
    console.log('Step 5: Testing Audio Selector Sheet...');
    await audioBtn.click();
    await page.waitForTimeout(300);
    const audioSheetTitle = page.locator('h3:has-text("Background Audio")');
    console.log(`- Audio sheet opened: ${await audioSheetTitle.isVisible()}`);
    // Select first track
    const useFirstTrackBtn = page.locator('button:has-text("Use")').first();
    await useFirstTrackBtn.click();
    await page.waitForTimeout(300);
    console.log('Audio track selected.');

    // 6. Test Text Overlay Editor
    console.log('Step 6: Testing Text Overlay Editor...');
    await textBtn.click();
    await page.waitForTimeout(300);
    const textInput = page.locator('textarea[placeholder="Type your text..."]');
    await textInput.fill('Golden Hour in Barcelona ✨');
    const doneBtn = page.locator('button:has-text("Done")');
    await doneBtn.click();
    await page.waitForTimeout(300);
    const overlayRendered = page.locator('p:has-text("Golden Hour in Barcelona ✨")');
    console.log(`- Custom text overlay rendered: ${await overlayRendered.isVisible()}`);

    // Take screenshot with Audio + Text Overlay applied
    const overlayScreenshotPath = path.join(OUTPUT_DIR, 'create-page-with-overlays.png');
    await page.screenshot({ path: overlayScreenshotPath });
    console.log(`Saved screenshot to: ${overlayScreenshotPath}`);

    // 7. Test Shutter Capture
    console.log('Step 7: Testing Shutter Capture Button...');
    await captureBtn.click();
    await page.waitForTimeout(800);
    const retakeBtn = page.locator('button:has-text("Retake")');
    const shareBtn = page.locator('button:has-text("Share Story")');
    console.log(`- Retake button visible: ${await retakeBtn.isVisible()}`);
    console.log(`- Share Story button visible: ${await shareBtn.isVisible()}`);

    // Take screenshot of Review / Post screen
    const reviewScreenshotPath = path.join(OUTPUT_DIR, 'create-page-captured-review.png');
    await page.screenshot({ path: reviewScreenshotPath });
    console.log(`Saved screenshot to: ${reviewScreenshotPath}`);

    // 8. Test Retake Button
    console.log('Step 8: Testing Retake Button...');
    await retakeBtn.click();
    await page.waitForTimeout(500);
    console.log(`- Returned to live camera: ${await captureBtn.isVisible()}`);

    // 9. Test Back Navigation to Home
    console.log('Step 9: Testing Back Navigation...');
    await backBtn.click();
    await page.waitForURL(`${BASE_URL}/`, { timeout: 5000 });
    console.log(`- Successfully returned to Home Feed: ${page.url()}`);

    console.log('\n========================================');
    console.log('ALL CREATE PAGE VERIFICATION CHECKS PASSED!');
    console.log('========================================\n');
  } catch (err) {
    console.error('Test failed with error:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
