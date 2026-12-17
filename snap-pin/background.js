chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, { type: 'start' });
  } catch (e) {
    // chrome:// 페이지, 웹 스토어 등에서는 실행할 수 없음
    chrome.action.setBadgeText({ tabId: tab.id, text: 'X' });
    console.warn(e);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type !== 'capture') return;
  chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' })
    .then((url) => sendResponse({ url }))
    .catch((e) => sendResponse({ error: e.message }));
  return true; // 비동기 응답
});

// 브라우저를 새로 켜거나 확장프로그램을 다시 로드하면 유지 목록을 비움
const clearPins = () => chrome.storage.local.clear();
chrome.runtime.onStartup.addListener(clearPins);
chrome.runtime.onInstalled.addListener(clearPins);

// 설치 전부터 열려 있던 탭에도 새로고침 없이 스크립트를 넣음
const inject = (tabId) =>
  chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
    .catch(() => {}); // chrome:// 등 실행할 수 없는 페이지
chrome.tabs.onActivated.addListener(({ tabId }) => inject(tabId));
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({})) inject(tab.id);
});
