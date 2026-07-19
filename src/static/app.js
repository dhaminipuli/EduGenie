// Configuration: Set this to your deployed FastAPI backend URL (e.g. "https://edugenie-api.onrender.com") when hosting on GitHub Pages
const API_BASE_URL = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost"
    ? ""
    : "https://your-backend-api-url.onrender.com"; // Replace with your actual production backend URL

// Application State
let chatHistory = [];
let uploadedFiles = [];

let activeCacheName = null;
let activeCacheFile = null;
let attachedImageFile = null;

// DOM Elements
const chatFeed = document.getElementById("chatFeed");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const btnSend = document.getElementById("btnSend");
const imageInput = document.getElementById("imageInput");
const btnAttachImage = document.getElementById("btnAttachImage");
const mediaPreviewContainer = document.getElementById("mediaPreviewContainer");
const imagePreview = document.getElementById("imagePreview");
const btnRemoveImage = document.getElementById("btnRemoveImage");
const btnResetChat = document.getElementById("btnResetChat");

const uploadZone = document.getElementById("uploadZone");
const assetInput = document.getElementById("assetInput");
const fileList = document.getElementById("fileList");
const cacheSelector = document.getElementById("cacheSelector");
const btnCreateCache = document.getElementById("btnCreateCache");
const activeCacheCard = document.getElementById("activeCacheCard");
const activeCacheLabel = document.getElementById("activeCacheLabel");
const activeCacheNameCode = document.getElementById("activeCacheName");
const btnClearCache = document.getElementById("btnClearCache");

// Configure Marked.js parameters (optional styling customizations)
marked.setOptions({
    breaks: true,
    gfm: true
});

// App Initialization
function init() {
    // Render Icons
    lucide.createIcons();
    
    // Event Listeners for Chat
    chatForm.addEventListener("submit", handleChatSubmit);
    btnAttachImage.addEventListener("click", () => imageInput.click());
    imageInput.addEventListener("change", handleImageSelect);
    btnRemoveImage.addEventListener("click", removeAttachedImage);
    btnResetChat.addEventListener("click", resetChat);
    
    // Auto-resize textarea inputs
    chatInput.addEventListener("input", function() {
        this.style.height = "auto";
        this.style.height = (this.scrollHeight - 6) + "px";
    });

    // Sidebar: Drag & Drop Ingestion
    uploadZone.addEventListener("click", () => assetInput.click());
    assetInput.addEventListener("change", handleAssetUploadSelect);
    
    uploadZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        uploadZone.style.borderColor = "var(--accent-primary)";
        uploadZone.style.background = "rgba(139, 92, 246, 0.08)";
    });
    
    uploadZone.addEventListener("dragleave", () => {
        uploadZone.style.borderColor = "rgba(255, 255, 255, 0.15)";
        uploadZone.style.background = "rgba(255, 255, 255, 0.02)";
    });
    
    uploadZone.addEventListener("drop", (e) => {
        e.preventDefault();
        uploadZone.style.borderColor = "rgba(255, 255, 255, 0.15)";
        uploadZone.style.background = "rgba(255, 255, 255, 0.02)";
        
        const files = e.dataTransfer.files;
        if (files.length > 0) {
            handleFileUpload(files[0]);
        }
    });

    // Caching actions
    btnCreateCache.addEventListener("click", handleCreateCache);
    btnClearCache.addEventListener("click", handleClearCache);
}

// ==========================================
// 1. File Uploading & Ingestion Processes
// ==========================================

function handleAssetUploadSelect(e) {
    if (e.target.files.length > 0) {
        handleFileUpload(e.target.files[0]);
    }
}

async function handleFileUpload(file) {
    // Show spinner in list
    const fileId = "file-" + Date.now();
    const tempFileItem = document.createElement("div");
    tempFileItem.className = "file-item";
    tempFileItem.id = fileId;
    tempFileItem.innerHTML = `
        <div class="file-info">
            <i data-lucide="loader" class="logo-icon animation-pulse"></i>
            <span class="file-name">Uploading ${file.name}...</span>
        </div>
    `;
    fileList.appendChild(tempFileItem);
    lucide.createIcons();
    
    // Remove empty state if present
    const emptyState = fileList.querySelector(".empty-state");
    if (emptyState) emptyState.remove();

    const formData = new FormData();
    formData.append("file", file);

    try {
        const response = await fetch(`${API_BASE_URL}/api/upload`, {
            method: "POST",
            body: formData
        });
        
        if (!response.ok) {
            throw new Error(`Upload failed with status: ${response.status}`);
        }
        
        const result = await response.json();
        const geminiFile = result.file;
        
        // Save to state
        uploadedFiles.push(geminiFile);
        
        // Replace temp item with uploaded item
        tempFileItem.innerHTML = `
            <div class="file-info">
                <i data-lucide="file-text"></i>
                <span class="file-name" title="${geminiFile.display_name}">${geminiFile.display_name}</span>
            </div>
            <button class="btn-icon-sm" onclick="removeIndexedFile('${geminiFile.name}', '${fileId}')" title="Delete file index">
                <i data-lucide="trash-2" style="width: 14px; height: 14px; color: var(--accent-danger)"></i>
            </button>
        `;
        lucide.createIcons();
        
        // Update Cache dropdown options
        updateCacheDropdown();
        
    } catch (err) {
        console.error(err);
        tempFileItem.innerHTML = `
            <div class="file-info" style="color: var(--accent-danger)">
                <i data-lucide="alert-circle" style="color: var(--accent-danger)"></i>
                <span class="file-name">Upload Failed</span>
            </div>
        `;
        lucide.createIcons();
        setTimeout(() => tempFileItem.remove(), 4000);
    }
}

function updateCacheDropdown() {
    cacheSelector.innerHTML = '<option value="">Select a file to cache...</option>';
    if (uploadedFiles.length === 0) {
        cacheSelector.disabled = true;
        btnCreateCache.disabled = true;
        return;
    }
    
    uploadedFiles.forEach(file => {
        const opt = document.createElement("option");
        opt.value = file.name;
        opt.textContent = file.display_name;
        cacheSelector.appendChild(opt);
    });
    
    cacheSelector.disabled = false;
    btnCreateCache.disabled = false;
}

// Global scope referencing removal
window.removeIndexedFile = function(fileName, elementId) {
    uploadedFiles = uploadedFiles.filter(f => f.name !== fileName);
    document.getElementById(elementId).remove();
    updateCacheDropdown();
    
    if (uploadedFiles.length === 0 && !fileList.querySelector(".file-item")) {
        fileList.innerHTML = '<div class="empty-state">No files uploaded yet</div>';
    }
};

// ==========================================
// 2. Gemini Context Caching Controls
// ==========================================

async function handleCreateCache() {
    const selectedFileName = cacheSelector.value;
    if (!selectedFileName) return;
    
    const fileObj = uploadedFiles.find(f => f.name === selectedFileName);
    
    // Set UI state to caching
    btnCreateCache.disabled = true;
    btnCreateCache.innerHTML = `<i data-lucide="loader" class="logo-icon"></i> Caching...`;
    lucide.createIcons();
    
    try {
        const response = await fetch(`${API_BASE_URL}/api/cache`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                file_name: fileObj.name,
                display_name: fileObj.display_name,
                ttl_seconds: 1800 // 30 minutes
            })
        });
        
        if (!response.ok) {
            throw new Error(`Caching failed with status: ${response.status}`);
        }
        
        const result = await response.json();
        
        // Save to state
        activeCacheName = result.cache_name;
        activeCacheFile = fileObj.display_name;
        
        // Update UI panels
        activeCacheLabel.textContent = fileObj.display_name;
        activeCacheNameCode.textContent = result.cache_name;
        
        activeCacheCard.style.display = "flex";
        
        // Disable Cache setup controls while cache is active
        cacheSelector.disabled = true;
        btnCreateCache.style.display = "none";
        
    } catch (err) {
        alert("Failed to create context cache on Gemini: " + err.message);
    } finally {
        btnCreateCache.disabled = false;
        btnCreateCache.innerHTML = `<i data-lucide="database"></i> Cache Asset (30m)`;
        lucide.createIcons();
    }
}

function handleClearCache() {
    activeCacheName = null;
    activeCacheFile = null;
    
    activeCacheCard.style.display = "none";
    cacheSelector.disabled = false;
    btnCreateCache.style.display = "inline-flex";
}

// ==========================================
// 3. User Attachments / Image Upload UI
// ==========================================

function handleImageSelect(e) {
    if (e.target.files.length > 0) {
        attachedImageFile = e.target.files[0];
        
        // Render thumbnail
        const reader = new FileReader();
        reader.onload = function(evt) {
            imagePreview.src = evt.target.result;
            mediaPreviewContainer.style.display = "block";
        };
        reader.readAsDataURL(attachedImageFile);
    }
}

function removeAttachedImage() {
    attachedImageFile = null;
    imageInput.value = "";
    mediaPreviewContainer.style.display = "none";
    imagePreview.src = "";
}

// ==========================================
// 4. Socratic Chat Feed & Streaming Responses
// ==========================================

function appendMessage(role, content = "", imageSrc = null) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `message ${role}`;
    
    let imageHtml = "";
    if (imageSrc) {
        imageHtml = `<img class="msg-attachment" src="${imageSrc}" alt="Attached HW File">`;
    }
    
    messageDiv.innerHTML = `
        <div class="message-content">
            ${imageHtml}
            <div class="text-body">${role === 'user' ? escapeHtml(content) : marked.parse(content)}</div>
        </div>
    `;
    
    chatFeed.appendChild(messageDiv);
    chatFeed.scrollTop = chatFeed.scrollHeight;
    return messageDiv;
}

function appendLoaderMessage() {
    const messageDiv = document.createElement("div");
    messageDiv.className = "message model";
    messageDiv.innerHTML = `
        <div class="message-content">
            <div class="pulse-loader">
                <span></span>
                <span></span>
                <span></span>
            </div>
            <div class="text-body" style="display:none;"></div>
        </div>
    `;
    chatFeed.appendChild(messageDiv);
    chatFeed.scrollTop = chatFeed.scrollHeight;
    return messageDiv;
}

async function handleChatSubmit(e) {
    e.preventDefault();
    const promptText = chatInput.value.trim();
    if (!promptText && !attachedImageFile) return;

    // Reset textarea sizing
    chatInput.value = "";
    chatInput.style.height = "auto";
    
    // Save image ref for UI appending, then clear states
    let localImageSrc = null;
    let localImageFile = attachedImageFile;
    if (attachedImageFile) {
        localImageSrc = imagePreview.src;
        removeAttachedImage();
    }

    // Render User message
    appendMessage("user", promptText, localImageSrc);
    
    // Disable inputs during network request
    chatInput.disabled = true;
    btnSend.disabled = true;
    
    // Stream Socratic answer from server
    await streamSocraticResponse(promptText, localImageFile);
    
    // Re-enable input states
    chatInput.disabled = false;
    btnSend.disabled = false;
    chatInput.focus();
}

async function streamSocraticResponse(prompt, imageFile) {
    // 1. Render Model loader bubble
    const modelBubble = appendLoaderMessage();
    const loaderElement = modelBubble.querySelector(".pulse-loader");
    const textBodyElement = modelBubble.querySelector(".text-body");

    // 2. Prepare FormData payload
    const formData = new FormData();
    formData.append("prompt", prompt);
    formData.append("history", JSON.stringify(chatHistory));
    
    if (activeCacheName) {
        formData.append("cache_name", activeCacheName);
    }
    
    if (imageFile) {
        formData.append("image", imageFile);
    }

    try {
        const response = await fetch(`${API_BASE_URL}/api/chat`, {
            method: "POST",
            body: formData
        });

        if (!response.ok) {
            throw new Error(`Server returned status: ${response.status}`);
        }

        // Hide loader pulse and show response area
        loaderElement.style.display = "none";
        textBodyElement.style.display = "block";

        // Read Server-Sent Events (SSE) body stream
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulatedText = "";

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n\n");
            
            // Re-assign the incomplete line to buffer
            buffer = lines.pop();

            for (const line of lines) {
                if (line.startsWith("data: ")) {
                    const dataStr = line.substring(6).trim();
                    if (dataStr) {
                        try {
                            const parsed = JSON.parse(dataStr);
                            if (parsed.chunk) {
                                accumulatedText += parsed.chunk;
                                textBodyElement.innerHTML = marked.parse(accumulatedText);
                                chatFeed.scrollTop = chatFeed.scrollHeight;
                            } else if (parsed.error) {
                                accumulatedText += `\n**[Error: ${parsed.error}]**`;
                                textBodyElement.innerHTML = marked.parse(accumulatedText);
                            }
                        } catch (jsonErr) {
                            console.error("JSON parsing error on stream:", jsonErr);
                        }
                    }
                }
            }
        }

        // If something remained in the buffer, parse it
        if (buffer && buffer.startsWith("data: ")) {
            const dataStr = buffer.substring(6).trim();
            if (dataStr) {
                try {
                    const parsed = JSON.parse(dataStr);
                    if (parsed.chunk) {
                        accumulatedText += parsed.chunk;
                        textBodyElement.innerHTML = marked.parse(accumulatedText);
                    }
                } catch (e) {}
            }
        }

        // Append this turn to historical memory
        chatHistory.push({ role: "user", content: prompt });
        chatHistory.push({ role: "model", content: accumulatedText });

    } catch (err) {
        console.error(err);
        loaderElement.style.display = "none";
        textBodyElement.style.display = "block";
        textBodyElement.innerHTML = `<span style="color: var(--accent-danger)">🚨 System Connection Interrupted: Failed to stream response. Please ensure backend server is active.</span>`;
    }
}

function resetChat() {
    chatHistory = [];
    chatFeed.innerHTML = `
        <div class="message system-intro">
            <div class="message-content">
                <h3>Workspace Reset 💡</h3>
                <p>EduGenie's chat session has been refreshed. Let's tackle a new topic! Ask a guiding question below.</p>
            </div>
        </div>
    `;
    removeAttachedImage();
}

function escapeHtml(text) {
    if (!text) return "";
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// Launch application
document.addEventListener("DOMContentLoaded", init);
