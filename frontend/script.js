// script.js
const STATUS_MESSAGE_ELEMENT = document.getElementById('global-status-message');

// --- C CLI COMMUNICATION MOCK & STATE ---
STATUS_MESSAGE_ELEMENT.innerHTML = "💡 **Running in Hybrid Simulation Mode:** FIFO and LRU use Mock C functions. Optimal uses the in-browser mock logic.";

// Local state to simulate the C backend's memory and process data for the UI
// IMPORTANT: This state is updated by the mockC_Step for FIFO/LRU to keep the UI in sync, 
// and directly by runCProgram for Optimal.
let mockState = {
    totalFrames: 0,
    frameSizeKB: 0,
    processes: [], // [{ id, pages: [frameIndex, ...], faults, hits, pageCount }]
    memory: [],    // [ {processId, pageId, loadTime} or null, ... ] 
    nextFreeFrame: 0, 
    simulationStep: 0, // Global counter used as 'time'
};

// Global state for the reference queue and tracking the current position
let simulationQueue = [];
let currentIndex = 0;


/**
 * MOCKS the C backend functions for FIFO and LRU. 
 * This logic should ultimately be moved to your compiled C application.
 */
function mockC_Step(algorithm, processId, pageId) {
    // --- C Backend Mock Logic for FIFO/LRU (Temporary JS implementation) ---
    const p = mockState.processes.find(pr => pr.id === processId);
    let frameIndex = p.pages[pageId];
    let action = 'fault';
    let replacementInfo = {};

    if (frameIndex !== -1) {
        // HIT
        action = 'hit';
        p.hits++;
        if (algorithm === 'LRU') {
            // LRU: Update loadTime (recency) on HIT
            mockState.memory[frameIndex].loadTime = mockState.simulationStep;
        }
        mockState.simulationStep++; 

    } else {
        // PAGE FAULT
        p.faults++;
        action = 'fault';
        
        let freeFrame = mockState.memory.findIndex(f => f.processId === null);
        let victimFrame = -1;

        if (freeFrame === -1) {
            // Memory Full: Find a victim (FIFO/LRU)
            let oldestTime = Infinity;
            
            mockState.memory.forEach((frame, index) => {
                // Find the frame with the lowest loadTime
                if (frame.loadTime !== -1 && frame.loadTime < oldestTime) {
                    oldestTime = frame.loadTime;
                    victimFrame = index;
                }
            });

            if (victimFrame !== -1) {
                const victimData = mockState.memory[victimFrame];
                replacementInfo = { 
                    evictedProcessId: victimData.processId, 
                    evictedPageId: victimData.pageId, 
                    evictedFrame: victimFrame 
                };

                const victimProcess = mockState.processes.find(pr => pr.id === victimData.processId);
                if (victimProcess && victimData.pageId < victimProcess.pages.length) {
                    victimProcess.pages[victimData.pageId] = -1; 
                }
                frameIndex = victimFrame; 
            } else {
                 throw new Error("Internal Mock Error: Memory full but replacement failed to find a victim.");
            }
        } else {
            frameIndex = freeFrame;
        }
        
        // Load New Page
        p.pages[pageId] = frameIndex;
        mockState.memory[frameIndex] = { 
            processId, 
            pageId, 
            loadTime: mockState.simulationStep // Set new load time on fault for both FIFO/LRU
        };
        mockState.simulationStep++;
    }
    
    return {
        ok: true,
        message: `${algorithm} step executed.`,
        frame: frameIndex,
        action: action, 
        processId: processId,
        pageId: pageId,
        replacement: replacementInfo, 
        currentState: mockState
    };
    // --- End C Backend Mock Logic ---
}


/**
 * Executes a simulated C command (INIT/LOAD/RESET) or the Optimal step.
 * Delegates FIFO/LRU steps to mockC_Step().
 */
async function runCProgram(command, args) {
    try {
        const [p1, p2, p3] = args;

        if (command === 'INIT') {
            const totalMemory = parseInt(p1, 10);
            const frameSize = parseInt(p2, 10);
            
            if (totalMemory <= 0 || frameSize <= 0 || totalMemory < frameSize) {
                throw new Error("Invalid memory configuration.");
            }
            mockState.totalFrames = Math.floor(totalMemory / frameSize);
            mockState.frameSizeKB = frameSize;
            mockState.processes = [];
            mockState.memory = new Array(mockState.totalFrames).fill(null).map(() => ({ processId: null, pageId: -1, loadTime: -1 }));
            mockState.nextFreeFrame = 0;
            mockState.simulationStep = 0;
            
            return { ok: true, output: JSON.stringify({ ok: true, message: "System initialized.", currentState: mockState }) };
        }
        
        if (command === 'RESET') {
            mockState.processes.forEach(p => { p.faults = 0; p.hits = 0; p.pages.fill(-1); });
            mockState.memory = new Array(mockState.totalFrames).fill(null).map(() => ({ processId: null, pageId: -1, loadTime: -1 }));
            mockState.nextFreeFrame = 0;
            mockState.simulationStep = 0;
            return { ok: true, output: JSON.stringify({ ok: true, message: "Simulation reset.", currentState: mockState }) };
        }

        if (command === 'LOAD') {
            const processId = p1;
            const fileSizeKB = parseInt(p2, 10);
            const requiredPages = Math.ceil(fileSizeKB / mockState.frameSizeKB);
            
            const newProcess = { id: processId, pages: new Array(requiredPages).fill(-1), faults: 0, hits: 0, pageCount: requiredPages };
            mockState.processes.push(newProcess);
            mockState.simulationStep += requiredPages; 

            return { ok: true, output: JSON.stringify({ ok: true, message: `Process ${processId} loaded.`, currentState: mockState }) };
        }
        
        if (command === 'STEP') {
            const processId = p1;
            const pageId = parseInt(p2, 10);
            const algorithm = p3;
            
            if (algorithm === 'FIFO' || algorithm === 'LRU') {
                // Delegate to the separate C mock function
                const result = mockC_Step(algorithm, processId, pageId);
                return { ok: true, output: JSON.stringify(result) };
            }
            
            if (algorithm === 'Optimal') {
                // Optimal (In-browser logic)
                
                const p = mockState.processes.find(pr => pr.id === processId);
                if (!p) throw new Error(`Process ${processId} not found during step.`);
                
                let frameIndex = p.pages[pageId];
                let action = 'fault';
                let replacementInfo = {};

                if (frameIndex !== -1) {
                    // HIT (Optimal doesn't need to update time on hit)
                    action = 'hit';
                    p.hits++;
                } else {
                    // PAGE FAULT
                    p.faults++;
                    action = 'fault';
                    
                    let freeFrame = mockState.memory.findIndex(f => f.processId === null);
                    let victimFrame = -1;

                    if (freeFrame === -1) {
                        // Memory Full: Find Optimal Victim
                        let maxFutureAccess = -1;
                        const remainingQueue = simulationQueue.slice(currentIndex + 1); 
                        
                        mockState.memory.forEach((frame, index) => {
                            if (frame.processId === null) return; 

                            let nextAccessStep = remainingQueue.findIndex(req => 
                                req.processId === frame.processId && req.pageId === frame.pageId
                            );

                            if (nextAccessStep === -1) {
                                nextAccessStep = Infinity; 
                            }
                            
                            if (nextAccessStep > maxFutureAccess) {
                                maxFutureAccess = nextAccessStep;
                                victimFrame = index;
                            }
                        });

                        if (victimFrame !== -1) {
                            const victimData = mockState.memory[victimFrame];
                            replacementInfo = { evictedProcessId: victimData.processId, evictedPageId: victimData.pageId, evictedFrame: victimFrame };
                            const victimProcess = mockState.processes.find(pr => pr.id === victimData.processId);
                            if (victimProcess && victimData.pageId < victimProcess.pages.length) {
                                victimProcess.pages[victimData.pageId] = -1; 
                            }
                            frameIndex = victimFrame; 
                        } else {
                            throw new Error("Internal Mock Error: Memory full but replacement failed to find a victim.");
                        }
                    } else {
                        frameIndex = freeFrame;
                    }
                    
                    // Load New Page
                    p.pages[pageId] = frameIndex;
                    mockState.memory[frameIndex] = { processId, pageId, loadTime: mockState.simulationStep }; // Still use time to track insertion order
                    mockState.simulationStep++; 
                }
                
                return {
                    ok: true,
                    output: JSON.stringify({
                        ok: true,
                        message: "Optimal step executed.",
                        frame: frameIndex,
                        action: action, 
                        processId: processId,
                        pageId: pageId,
                        replacement: replacementInfo, 
                        currentState: mockState
                    })
                };
            }

            throw new Error(`Unknown algorithm: ${algorithm}`);
        }

        return { ok: false, output: JSON.stringify({ error: `Unknown command: ${command}` }) };

    } catch (e) {
        console.error("Mock Simulation Error:", e);
        return { ok: false, output: JSON.stringify({ error: `Mock logic failed: ${e.message}` }) };
    }
}
// --- END C CLI COMMUNICATION MOCK MODIFICATIONS ---


// Global state and status elements
let isInitialized = false;
let processColors = {};
let colorIndex = 0;
const colors = ['#007bff', '#28a745', '#ffc107', '#17a2b8', '#dc3545', '#6f42c1', '#fd7e14', '#20c997'];


// === DOM Element References ===
const totalMemoryInput = document.getElementById('totalMemory');
const frameSizeInput = document.getElementById('frameSize');
const algorithmSelect = document.getElementById('algorithm');
const initBtn = document.getElementById('init-btn');
const fileInput = document.getElementById('file-input');
const stepBtn = document.getElementById('step-btn');
const resetBtn = document.getElementById('reset-btn');
const memoryGrid = document.getElementById('memory-grid');
const processList = document.getElementById('process-list');
const logList = document.getElementById('log');
const faultsSpan = document.getElementById('faults');
const hitsSpan = document.getElementById('hits');
const hitRatioSpan = document.getElementById('hit-ratio');
const pageTableBody = document.querySelector('#page-table tbody');
const pageTableContainer = document.getElementById('page-table');
const pageTableEmpty = document.getElementById('page-table-empty');


// ===============================================
// === Helper Functions for UI and Data ===
// ===============================================

function updateUIState(initialized, canStep = false) {
    isInitialized = initialized;
    stepBtn.disabled = !(initialized && mockState.processes.length > 0 && simulationQueue.length > currentIndex); 
    resetBtn.disabled = !initialized;
    initBtn.disabled = initialized;
    fileInput.disabled = !initialized;
    totalMemoryInput.disabled = initialized;
    frameSizeInput.disabled = initialized;
    algorithmSelect.disabled = initialized;
    
    // Update frame size label
    const frameSizeLabel = document.getElementById('frameSizeLabel');
    if (frameSizeLabel) {
        frameSizeLabel.textContent = mockState.frameSizeKB > 0 ? mockState.frameSizeKB : 'N/A';
    }
}

function updateStatistics(processStates) {
    let totalFaults = 0;
    let totalHits = 0;
    if (Array.isArray(processStates)) {
        processStates.forEach(p => {
            totalFaults += p.faults || 0;
            totalHits += p.hits || 0;
        });
    }
    
    const totalAccesses = totalFaults + totalHits;
    const hitRatio = totalAccesses > 0 ? (totalHits / totalAccesses * 100).toFixed(2) : 0;
    
    faultsSpan.textContent = totalFaults;
    hitsSpan.textContent = totalHits;
    hitRatioSpan.textContent = `${hitRatio}%`;
}


function renderPageTable(pageTable, currentPageId, action) {
    pageTableBody.innerHTML = '';
    
    if (!pageTable || pageTable.length === 0) {
        pageTableContainer.style.display = 'none';
        pageTableEmpty.style.display = 'block';
        return;
    }
    
    pageTableContainer.style.display = 'table';
    pageTableEmpty.style.display = 'none';

    pageTable.forEach((frameIndex, pageId) => {
        const row = pageTableBody.insertRow();
        row.dataset.pageId = pageId;
        
        const inMemory = frameIndex !== -1;
        let statusText = inMemory ? `F${frameIndex}` : 'Not Loaded';
        let statusClass = inMemory ? 'status-hit' : 'status-fault';

        row.insertCell().textContent = pageId; 
        
        const frameCell = row.insertCell();
        frameCell.textContent = statusText;
        frameCell.classList.add(statusClass);
        
        row.insertCell().textContent = inMemory ? 'In Memory' : 'Swapped Out';


        if (pageId === currentPageId) {
            row.classList.add('current-access');
            
            const statusCell = row.cells[1];
            statusCell.classList.remove('status-hit', 'status-fault');
            
            if (action === 'hit') {
                statusCell.textContent = `F${frameIndex}`;
                statusCell.classList.add('status-hit');
            } else if (action === 'fault') {
                statusCell.textContent = `F${frameIndex} (Loaded)`; 
                statusCell.classList.add('status-fault');
            }
        }
    });
}


function renderMemoryGrid(memoryState) {
    memoryGrid.innerHTML = '';
    
    if (!memoryState || memoryState.length === 0) {
        memoryGrid.innerHTML = '<div class="empty-state">Initialize the system to see memory frames.</div>';
        return;
    }

    memoryState.forEach((frame, index) => {
        const frameDiv = document.createElement('div');
        frameDiv.classList.add('frame');
        frameDiv.dataset.frameIndex = index;
        
        const indexSpan = document.createElement('span');
        indexSpan.classList.add('frame-index');
        indexSpan.textContent = `F${index}`;
        frameDiv.appendChild(indexSpan);

        if (frame && frame.processId !== null) { 
            frameDiv.classList.add('filled');
            
            frameDiv.style.backgroundColor = processColors[frame.processId] || '#28a745';
            
            const pidDisplay = frame.processId.length > 5 ? frame.processId.slice(0, 5) + '...' : frame.processId;
            
            const contentDiv = document.createElement('div');
            contentDiv.classList.add('frame-content');
            contentDiv.innerHTML = `P:${pidDisplay}<br>Pg:${frame.pageId}`;
            frameDiv.appendChild(contentDiv);

        }
        memoryGrid.appendChild(frameDiv);
    });
    document.querySelectorAll('.frame:not(.filled)').forEach(f => f.classList.add('free-frame'));
    document.querySelectorAll('.frame.filled').forEach(f => f.classList.add('allocated-frame'));
}

function logEvent(type, message) {
    const li = document.createElement('li');
    li.textContent = message;
    li.classList.add(type); 
    
    const emptyState = logList.querySelector('.empty-state');
    if (emptyState) emptyState.remove();

    while (logList.children.length > 20) {
        logList.removeChild(logList.lastChild);
    }
    logList.prepend(li);
}

function findProcessById(processes, processId) {
    if (!Array.isArray(processes)) return null;
    return processes.find(p => p.id === processId);
}

function updateVisualization(result, currentState, stepInfo) {
    renderMemoryGrid(currentState.memory);
    updateStatistics(currentState.processes);
    
    const currentProcess = findProcessById(currentState.processes, stepInfo.processId);
    if (currentProcess) {
        renderPageTable(
            currentProcess.pages, 
            stepInfo.pageId, 
            result.action
        );
    }
    
    let logMessage = `Step ${currentIndex + 1}: P "${stepInfo.processId}" requests Page "${stepInfo.pageId}". (Algo: ${algorithmSelect.value})`;
    
    document.querySelectorAll('.frame').forEach(f => f.classList.remove('highlighted', 'replaced'));
    
    const targetFrame = memoryGrid.children[result.frame];
    
    if (result.action === 'fault') {
        logMessage += ` 💥 PAGE FAULT!`;

        if (result.replacement && result.replacement.evictedFrame !== undefined) {
            const evictedFrame = memoryGrid.children[result.replacement.evictedFrame];
            if (evictedFrame) {
                evictedFrame.classList.add('replaced'); 
                setTimeout(() => evictedFrame.classList.remove('replaced'), 1000);
            }
            logMessage += ` Page P:${result.replacement.evictedProcessId}/Pg:${result.replacement.evictedPageId} evicted from F${result.replacement.evictedFrame}.`;
        }
        
        logMessage += ` Loaded into frame F${result.frame}.`;
            
        if (targetFrame) {
            targetFrame.classList.add('highlighted');
            setTimeout(() => targetFrame.classList.remove('highlighted'), 1000);
        }
    } else {
        logMessage += ` ✅ HIT! Page found at Frame ${result.frame}.`;
        
        if (targetFrame) {
            targetFrame.classList.add('highlighted');
            setTimeout(() => targetFrame.classList.remove('highlighted'), 1000);
        }
    }

    logEvent(result.action, logMessage);
}


// ===============================================
// === Core Simulation Functions (CLI Calls) ===
// ===============================================

async function sendCLICommand(command, args) {
    STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#4a90e2';
    STATUS_MESSAGE_ELEMENT.textContent = `Executing simulation command: ${command}`;
    
    try {
        const response = await runCProgram(command, args);

        if (!response.ok) {
             STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
             STATUS_MESSAGE_ELEMENT.textContent = `Simulation Failed. See console for details.`;
             const result = JSON.parse(response.output);
             console.error("Simulation Error:", result.error || response.output);
             return null;
        }

        const result = JSON.parse(response.output);
        if (result.error && result.ok !== true) { 
             STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
             STATUS_MESSAGE_ELEMENT.textContent = `Simulation Error: ${result.error}`;
             return null;
        }

        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#27ae60';
        STATUS_MESSAGE_ELEMENT.textContent = result.message || `Command ${command} executed successfully.`;
        return result;

    } catch (error) {
        console.error('Simulation Bridge Failure:', error);
        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
        STATUS_MESSAGE_ELEMENT.textContent = `CRITICAL FAILURE: ${error.message}`;
        return null;
    }
}


async function initSimulator() {
    const totalMemory = parseInt(totalMemoryInput.value, 10);
    const frameSize = parseInt(frameSizeInput.value, 10);

    if (totalMemory <= 0 || frameSize <= 0 || totalMemory < frameSize) {
        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
        STATUS_MESSAGE_ELEMENT.textContent = "Invalid input. Total memory must be greater than or equal to frame size.";
        return;
    }
    
    logList.innerHTML = '<p class="empty-state">Run simulation steps to see log entries.</p>';
    processList.innerHTML = '<p class="empty-state">No processes loaded. Upload files to begin simulation.</p>';
    updateStatistics([]);
    processColors = {};
    colorIndex = 0;
    simulationQueue = [];
    currentIndex = 0;
    
    pageTableBody.innerHTML = '';
    pageTableContainer.style.display = 'none';
    pageTableEmpty.style.display = 'block';
    
    const result = await sendCLICommand('INIT', [totalMemory.toString(), frameSize.toString()]);
    
    if (result && result.ok) {
        renderMemoryGrid(result.currentState.memory);
        logEvent('load', `System initialized: ${totalMemory} KB total, ${frameSize} KB frames. Total Frames: ${mockState.totalFrames}.`);
        updateUIState(true, false);
    } else {
         updateUIState(false);
    }
}

// Helper to generate a realistic reference queue exhibiting strong phase locality
function generateQueue() {
    if (mockState.processes.length === 0) return [];
    
    // Total number of memory accesses to simulate 
    const ACCESSES_TO_GENERATE = 500; 

    // Define the size of the "hot" set of pages being actively used in a phase
    const PHASE_PAGE_COUNT = 8; 

    // The number of steps the simulation stays within a single hot set before shifting
    const PHASE_LENGTH = 50; 
    
    // List all unique pages globally
    const allPages = [];
    mockState.processes.forEach(p => {
        for (let i = 0; i < p.pageCount; i++) {
            allPages.push({ processId: p.id, pageId: i });
        }
    });

    if (allPages.length === 0) return [];

    const newQueue = [];
    let currentWorkingSet = [];

    // Initialize the first working set
    let currentPhaseStart = 0;
    for (let i = 0; i < Math.min(PHASE_PAGE_COUNT, allPages.length); i++) {
        currentWorkingSet.push(allPages[i]);
    }
    
    
    // Generate the queue
    for (let i = 0; i < ACCESSES_TO_GENERATE; i++) {
        // Check for phase shift
        if (i > 0 && i % PHASE_LENGTH === 0) {
            // SHIFT PHASE: Move the start of the phase
            currentPhaseStart = (currentPhaseStart + PHASE_PAGE_COUNT) % allPages.length; 
            
            // Build the new working set by sequentially picking the next N pages
            currentWorkingSet = [];
            for (let j = 0; j < PHASE_PAGE_COUNT; j++) {
                const pageIndex = (currentPhaseStart + j) % allPages.length;
                currentWorkingSet.push(allPages[pageIndex]);
            }
        }
        
        // 90% chance of access *within* the working set (Strong Locality)
        if (Math.random() < 0.90 && currentWorkingSet.length > 0) {
            const randomIndex = Math.floor(Math.random() * currentWorkingSet.length);
            newQueue.push(currentWorkingSet[randomIndex]);
        } else {
            // 10% chance of random access outside the working set
            const randomIndex = Math.floor(Math.random() * allPages.length);
            newQueue.push(allPages[randomIndex]);
        }
    }
    
    return newQueue; 
}


async function loadProcesses(event) {
    if (!isInitialized) {
        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
        STATUS_MESSAGE_ELEMENT.textContent = "Error: Please initialize the memory system first.";
        return;
    }
    
    const files = event.target.files;
    if (files.length === 0) return;
    
    processColors = {};
    colorIndex = 0;
    simulationQueue = []; 
    currentIndex = 0;

    // Hard reset ALL simulation state for a clean run 
    mockState.processes = [];
    mockState.memory = new Array(mockState.totalFrames).fill(null).map(() => ({ processId: null, pageId: -1, loadTime: -1 }));
    mockState.nextFreeFrame = 0;
    mockState.simulationStep = 0;
    
    processList.innerHTML = ''; 
    stepBtn.disabled = true;
    
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        
        const fileSizeKB = Math.ceil(file.size / 1024); 
        const rawProcessId = file.name.split('.')[0].replace(/[^a-zA-Z0-9_]/g, ''); 
        const processId = rawProcessId || `P${i+1}`;

        if (!processColors[processId]) {
            processColors[processId] = colors[colorIndex % colors.length];
            colorIndex++;
        }

        const result = await sendCLICommand('LOAD', [processId, fileSizeKB.toString()]);

        const li = document.createElement('li');
        li.textContent = `P: ${processId}, Size: ${fileSizeKB} KB`;
        li.style.color = processColors[processId];
        processList.appendChild(li);


        if (result && result.ok) {
            renderMemoryGrid(result.currentState.memory);
            
            const currentProcess = findProcessById(result.currentState.processes, processId);
            const pageCount = currentProcess ? currentProcess.pageCount : '?';
            
            logEvent('load', `Process P:${processId} loaded. Requires ${pageCount} pages (${fileSizeKB} KB).`);
        } else {
            li.textContent += " (Allocation Failed)";
            li.style.color = 'var(--error-color)';
        }
    }
    
    event.target.value = null; 

    simulationQueue = generateQueue();
    updateUIState(true, simulationQueue.length > 0); 
    if (simulationQueue.length > 0) {
        logEvent('load', `Generated new reference queue of ${simulationQueue.length} accesses.`);
    }
}


function stepSimulation() {
    stepBtn.disabled = true; 
    const algorithm = algorithmSelect.value;
    
    if (currentIndex >= simulationQueue.length) {
        logEvent('finish', 'Simulation complete. Reset or upload new files to start a new simulation run.');
        updateUIState(true, false);
        return;
    }

    const { processId, pageId } = simulationQueue[currentIndex];
    
    const args = [processId, pageId.toString(), algorithm];
    
    sendCLICommand('STEP', args)
    .then(data => {
        if (!data || !data.ok || data.error) return;
        
        updateVisualization(data, data.currentState, {
            processId: data.processId,
            pageId: data.pageId,
            step: currentIndex + 1,
        });

        currentIndex++;

    })
    .finally(() => {
        setTimeout(() => {
            if (isInitialized && currentIndex < simulationQueue.length) {
                stepBtn.disabled = false; 
            } else if (currentIndex >= simulationQueue.length) {
                logEvent('finish', 'Simulation sequence finished.');
            }
        }, 500); 
    });
}


function resetSimulation() {
    sendCLICommand('RESET', [])
    .then(result => {
        if (result && result.ok) {
            logList.innerHTML = '<p class="empty-state">Run simulation steps to see log entries.</p>';
            pageTableBody.innerHTML = '';
            pageTableContainer.style.display = 'none';
            pageTableEmpty.style.display = 'block';
            updateStatistics([]);
            
            simulationQueue = generateQueue(); // Regenerate a fresh queue
            currentIndex = 0;
            
            renderMemoryGrid(result.currentState.memory);
            logEvent('load', `Simulation reset. Running a new sequence with the ${algorithmSelect.value} algorithm.`);
            updateUIState(true, simulationQueue.length > 0); 
        }
    });
}


// ===============================================
// === Event Listeners ===
// ===============================================
initBtn.addEventListener('click', initSimulator);
fileInput.addEventListener('change', loadProcesses);
stepBtn.addEventListener('click', stepSimulation);
resetBtn.addEventListener('click', resetSimulation);

document.addEventListener('DOMContentLoaded', () => {
    const fileDropArea = document.querySelector('.file-drop-area');
    if(fileDropArea) {
        fileDropArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            fileDropArea.classList.add('dragover');
        });
        fileDropArea.addEventListener('dragleave', (e) => {
            e.preventDefault();
            fileDropArea.classList.remove('dragover');
        });
        fileDropArea.addEventListener('drop', (e) => {
            e.preventDefault();
            fileDropArea.classList.remove('dragover');
            fileInput.files = e.dataTransfer.files;
            fileInput.dispatchEvent(new Event('change'));
        });
    }
    
    STATUS_MESSAGE_ELEMENT.textContent = 'Configure settings and click "Initialize Memory System" to start the simulation.';
    updateUIState(false);
});