document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const providerSelect = document.getElementById('provider-select');
    const customUrlInput = document.getElementById('custom-url');
    const customModelInput = document.getElementById('custom-model');
    const apiKeysTextarea = document.getElementById('api-keys');
    const startCheckButton = document.getElementById('start-check');
    const stopCheckButton = document.getElementById('stop-check');
    const progressBar = document.getElementById('progress-bar');
    const progressText = document.getElementById('progress-text');
    const validKeysList = document.getElementById('valid-keys-list');
    const invalidKeysList = document.getElementById('invalid-keys-list');
    const validCountSpan = document.getElementById('valid-count');
    const invalidCountSpan = document.getElementById('invalid-count');
    const exportValidKeysButton = document.getElementById('export-valid-keys');
    const exportInvalidKeysButton = document.getElementById('export-invalid-keys');

    let isChecking = false;
    let stopFlag = false;
    const CONCURRENT_LIMIT = 5;

    const providerConfig = {
        openai: {
            url: 'https://api.openai.com/v1/models',
            method: 'GET',
            headers: (key) => ({ 'Authorization': `Bearer ${key}` })
        },
        gemini: {
            url: (key) => `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`,
            method: 'GET',
            headers: () => ({})
        },
        anthropic: {
            url: 'https://api.anthropic.com/v1/messages',
            method: 'POST',
            headers: (key) => ({
                'x-api-key': key,
                'anthropic-version': '2023-06-01',
                'content-type': 'application/json'
            }),
            body: () => JSON.stringify({
                model: "claude-3-haiku-20240307",
                max_tokens: 1,
                messages: [{ role: "user", content: "hi" }]
            })
        },
        groq: {
            url: 'https://api.groq.com/openai/v1/models',
            method: 'GET',
            headers: (key) => ({ 'Authorization': `Bearer ${key}` })
        },
        moonshot: {
            url: 'https://api.moonshot.cn/v1/models',
            method: 'GET',
            headers: (key) => ({ 'Authorization': `Bearer ${key}` })
        },
    };

    // --- Event Listeners ---
    providerSelect.addEventListener('change', () => {
        const isCustom = providerSelect.value === 'custom';
        customUrlInput.style.display = isCustom ? 'block' : 'none';
        customModelInput.style.display = isCustom ? 'block' : 'none';
    });

    startCheckButton.addEventListener('click', () => {
        if (isChecking) return;
        const keys = apiKeysTextarea.value.split('\n').map(k => k.trim()).filter(k => k);
        if (keys.length === 0) {
            alert('请输入至少一个API Key。');
            return;
        }
        startConcurrentCheck(keys);
    });

    stopCheckButton.addEventListener('click', () => {
        if (isChecking) {
            stopFlag = true;
            stopCheckButton.textContent = "正在停止...";
            stopCheckButton.disabled = true;
        }
    });

    exportValidKeysButton.addEventListener('click', () => {
        const validKeys = Array.from(validKeysList.children).map(item => {
            return item.querySelector('.key-string').textContent;
        });

        if (validKeys.length > 0) {
            const content = validKeys.join('\n');
            downloadFile('valid_keys.txt', content, 'text/plain');
        } else {
            alert('没有有效的 Key 可以导出。');
        }
    });

    exportInvalidKeysButton.addEventListener('click', () => {
        const invalidKeys = Array.from(invalidKeysList.children).map(item => {
            const key = item.querySelector('.key-string').textContent;
            const reason = item.querySelector('.reason-icon').dataset.tooltip;
            return `"${key}","${reason.replace(/"/g, '""')}"`;
        });

        if (invalidKeys.length > 0) {
            const content = 'Key,Reason\n' + invalidKeys.join('\n');
            downloadFile('invalid_keys.csv', content, 'text/csv');
        } else {
            alert('没有无效的 Key 可以导出。');
        }
    });

    // --- Core Functions ---
    function setupInitialUI() {
        providerSelect.dispatchEvent(new Event('change'));
        stopCheckButton.disabled = true;
        startCheckButton.disabled = false;
        stopCheckButton.textContent = "停止检测";
    }

    function resetUIForCheck() {
        validKeysList.innerHTML = '';
        invalidKeysList.innerHTML = '';
        validCountSpan.textContent = '0';
        invalidCountSpan.textContent = '0';
        updateProgress(0, 0);
    }

    async function startConcurrentCheck(keys) {
        isChecking = true;
        stopFlag = false;
        startCheckButton.disabled = true;
        stopCheckButton.disabled = false;
        stopCheckButton.textContent = "停止检测";
        resetUIForCheck();

        const totalKeys = keys.length;
        let completedCount = 0;
        let validKeys = [];
        let invalidKeys = [];

        const queue = [...keys];

        const worker = async () => {
            while (queue.length > 0) {
                if (stopFlag) break;
                const key = queue.shift();
                if (key) {
                    const result = await checkApiKey(key);
                    if (!stopFlag) {
                        const keyElement = document.createElement('div');
                        const keySpan = document.createElement('span');
                        keySpan.className = 'key-string';
                        keySpan.textContent = key;
                        keyElement.appendChild(keySpan);

                        if (result.isValid) {
                            validKeys.push(key);
                            keyElement.className = 'key-item valid-key-item';
                            const validIcon = document.createElement('div');
                            validIcon.className = 'valid-icon';
                            validIcon.dataset.tooltip = result.reason || 'Validation Successful';
                            validIcon.textContent = '✓';
                            keyElement.appendChild(validIcon);
                            validKeysList.appendChild(keyElement);
                        } else {
                            invalidKeys.push({ key, reason: result.reason });
                            keyElement.className = 'key-item invalid-key-item';
                            const reasonIcon = document.createElement('div');
                            reasonIcon.className = 'reason-icon';
                            reasonIcon.dataset.tooltip = result.reason;
                            reasonIcon.textContent = '!';
                            keyElement.appendChild(reasonIcon);
                            invalidKeysList.appendChild(keyElement);
                        }
                        completedCount++;
                        validCountSpan.textContent = validKeys.length;
                        invalidCountSpan.textContent = invalidKeys.length;
                        updateProgress(completedCount, totalKeys);
                    }
                }
            }
        };

        const workers = Array(CONCURRENT_LIMIT).fill(null).map(worker);
        await Promise.all(workers);

        isChecking = false;
        startCheckButton.disabled = false;
        stopCheckButton.disabled = true;
        stopCheckButton.textContent = "停止检测";
        if (stopFlag) {
            progressText.textContent = `已停止。已完成 ${completedCount}/${totalKeys}`;
        } else {
            progressText.textContent = `检测完成！ ${completedCount}/${totalKeys}`;
        }
    }

    async function checkApiKey(key) {
        const provider = providerSelect.value;
        let url, options;

        try {
            if (provider === 'custom') {
                const customUrl = customUrlInput.value.trim();
                if (!customUrl) throw new Error('自定义URL不能为空。');
                url = customUrl;
                options = {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: customModelInput.value.trim() || "custom-model",
                        messages: [{ role: "user", content: "ping" }]
                    })
                };
            } else {
                const config = providerConfig[provider];
                url = typeof config.url === 'function' ? config.url(key) : config.url;
                options = {
                    method: config.method,
                    headers: config.headers(key),
                    body: config.body ? config.body() : null
                };
                if (options.method === 'GET' || !options.body) {
                    delete options.body;
                }
            }

            const response = await fetch(url, options);

            if (response.ok) {
                try {
                    const data = await response.json();
                    let info = "验证成功。";
                    if (data.data && data.data.length > 0) {
                        info += ` 发现 ${data.data.length} 个模型。`;
                    }
                    return { isValid: true, reason: info };
                } catch (e) {
                    return { isValid: true, reason: "验证成功 (非JSON响应)。" };
                }
            } else {
                let reason = `HTTP ${response.status}`;
                try {
                    const errorData = await response.json();
                    reason += `: ${errorData.error?.message || JSON.stringify(errorData)}`;
                } catch (e) {
                    reason += ` - ${response.statusText}`;
                }
                return { isValid: false, reason };
            }
        } catch (error) {
            return { isValid: false, reason: error.message || '网络或脚本错误' };
        }
    }

    function updateProgress(completed, total) {
        const percentage = total === 0 ? 0 : (completed / total) * 100;
        progressBar.style.width = `${percentage}%`;
        progressText.textContent = `检测中... ${completed}/${total}`;
    }

    function downloadFile(filename, content, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // --- Tooltip Handling ---
    let tooltipElement;

    [validKeysList, invalidKeysList].forEach(list => {
        list.addEventListener('mouseover', (e) => {
            const icon = e.target.closest('.valid-icon, .reason-icon');
            if (icon) {
                const reason = icon.dataset.tooltip;
                if (reason) {
                    tooltipElement = document.createElement('div');
                    tooltipElement.className = 'tooltip';
                    tooltipElement.textContent = reason;
                    document.body.appendChild(tooltipElement);
                    positionTooltip(icon, tooltipElement);
                    requestAnimationFrame(() => {
                        tooltipElement.style.opacity = '1';
                    });
                }
            }
        });

        list.addEventListener('mouseout', (e) => {
            const icon = e.target.closest('.valid-icon, .reason-icon');
            if (icon && tooltipElement) {
                tooltipElement.remove();
                tooltipElement = null;
            }
        });
    });
    
    function positionTooltip(target, tooltip) {
        const rect = target.getBoundingClientRect();
        const tooltipRect = tooltip.getBoundingClientRect();
        let top = rect.top - tooltipRect.height - 10;
        let left = rect.left + (rect.width / 2) - (tooltipRect.width / 2);
        if (top < 0) top = rect.bottom + 10;
        if (left < 0) left = 5;
        if (left + tooltipRect.width > window.innerWidth) {
            left = window.innerWidth - tooltipRect.width - 5;
        }
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
    }

    // --- Initial Setup ---
    setupInitialUI();
});
