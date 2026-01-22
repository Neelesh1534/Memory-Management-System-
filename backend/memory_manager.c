#include "C:\Users\ANANYA\mmsp-2\mmsp\backend\manager_manager.h"
#include <stdbool.h>

// --- System Management ---

SystemState* init_system(int total_memory_kb, int frame_size_kb) {
    SystemState *state = (SystemState*)malloc(sizeof(SystemState));
    if (!state) return NULL;

    state->total_frames = total_memory_kb / frame_size_kb;
    state->frame_size_kb = frame_size_kb;
    state->next_time_stamp = 0;
    state->process_count = 0;

    state->memory = (Frame*)calloc(state->total_frames, sizeof(Frame));
    if (!state->memory) {
        free(state);
        return NULL;
    }

    for (int i = 0; i < state->total_frames; i++) {
        state->memory[i].page_id = -1;
        state->memory[i].load_time = -1;
        state->memory[i].process_id[0] = '\0';
    }

    return state;
}

void cleanup_system(SystemState *state) {
    if (state) {
        if (state->memory) free(state->memory);
        free(state);
    }
}

void reset_system(SystemState *state) {
    if (!state) return;
    
    // Reset process stats and page tables
    for (int i = 0; i < state->process_count; i++) {
        state->processes[i].faults = 0;
        state->processes[i].hits = 0;
        for (int j = 0; j < state->processes[i].page_count; j++) {
            state->processes[i].page_table[j] = -1;
        }
    }
    
    // Reset physical memory
    for (int i = 0; i < state->total_frames; i++) {
        state->memory[i].page_id = -1;
        state->memory[i].load_time = -1;
        state->memory[i].process_id[0] = '\0';
    }
    
    state->next_time_stamp = 0;
}

// --- Process Management ---

Process* find_process_c(SystemState *state, const char *process_id) {
    if (!state) return NULL;
    for (int i = 0; i < state->process_count; i++) {
        if (strcmp(state->processes[i].id, process_id) == 0) {
            return &state->processes[i];
        }
    }
    return NULL;
}

int load_process(SystemState *state, const char *process_id, int size_kb) {
    if (state->process_count >= MAX_PROCESSES) return -1; 
    if (!state) return -3;

    Process *p = &state->processes[state->process_count];
    strcpy(p->id, process_id);
    p->page_count = (size_kb + state->frame_size_kb - 1) / state->frame_size_kb; 
    p->faults = 0;
    p->hits = 0;

    if (p->page_count > MAX_PAGES) return -2; 

    for(int i = 0; i < p->page_count; i++) {
        p->page_table[i] = -1;
    }

    state->process_count++;
    return 0;
}

// --- Page Replacement Logic ---

int find_victim_frame_c(SystemState *state) {
    int victim_frame = -1;
    int oldest_time = INT_MAX; 

    for (int i = 0; i < state->total_frames; i++) {
        // 1. Free Frame
        if (state->memory[i].page_id == -1) {
            return i; 
        }

        // 2. Find oldest (FIFO/LRU)
        if (state->memory[i].load_time < oldest_time) {
            oldest_time = state->memory[i].load_time;
            victim_frame = i;
        }
    }
    return victim_frame;
}

// Returns the resulting frame index
int step_simulation_c(SystemState *state, const char *algo, const char *process_id, int page_id) {
    
    Process *current_proc = find_process_c(state, process_id);
    if (!current_proc) return -1; 

    int *page_entry = &current_proc->page_table[page_id];
    int frame_index = *page_entry;
    
    if (frame_index != -1) {
        // --- HIT ---
        current_proc->hits++;
        if (strcmp(algo, "LRU") == 0) {
            state->memory[frame_index].load_time = state->next_time_stamp;
        }
        state->next_time_stamp++;
        return frame_index;

    } else {
        // --- PAGE FAULT ---
        current_proc->faults++;
        
        int victim_frame = find_victim_frame_c(state); 
        if (victim_frame == -1) return -2; // Error: Should not happen if logic is correct

        // Eviction 
        if (state->memory[victim_frame].page_id != -1) {
             Process *victim_proc = find_process_c(state, state->memory[victim_frame].process_id);
             if (victim_proc && state->memory[victim_frame].page_id < victim_proc->page_count) {
                 victim_proc->page_table[state->memory[victim_frame].page_id] = -1;
             }
        }

        // Load New Page
        *page_entry = victim_frame;
        
        Frame *frame = &state->memory[victim_frame];
        strcpy(frame->process_id, process_id);
        frame->page_id = page_id;
        
        frame->load_time = state->next_time_stamp;
        state->next_time_stamp++;
        
        return victim_frame;
    }
}

// --- JSON Serialization (CRITICAL FOR NODE.JS COMMUNICATION) ---

void print_json_state(SystemState *state, const char *action, int frame_index, const char* message) {
    if (!state) {
        printf("{\"ok\": false, \"error\": \"System not initialized.\"}\n");
        return;
    }
    
    printf("{");
    printf("\"ok\": true,");
    printf("\"message\": \"%s\",", message);
    printf("\"frame\": %d,", frame_index);
    printf("\"action\": \"%s\",", action);
    
    // --- Current State Object ---
    printf("\"currentState\": {");
        printf("\"totalFrames\": %d,", state->total_frames);
        printf("\"frameSizeKB\": %d,", state->frame_size_kb);
        printf("\"simulationStep\": %d,", state->next_time_stamp);
        
        // --- Memory Array ---
        printf("\"memory\": [");
        for (int i = 0; i < state->total_frames; i++) {
            printf("{");
            // The process ID must be sanitized if it contained quotes, but for filenames, this is safe
            printf("\"processId\": \"%s\",", state->memory[i].process_id); 
            printf("\"pageId\": %d,", state->memory[i].page_id);
            printf("\"loadTime\": %d", state->memory[i].load_time);
            printf("}%s", (i == state->total_frames - 1) ? "" : ",");
        }
        printf("],");
        
        // --- Processes Array ---
        printf("\"processes\": [");
        for (int i = 0; i < state->process_count; i++) {
            Process *p = &state->processes[i];
            printf("{");
            printf("\"id\": \"%s\",", p->id);
            printf("\"faults\": %d,", p->faults);
            printf("\"hits\": %d,", p->hits);
            printf("\"pageCount\": %d,", p->page_count);
            // Page Table Array
            printf("\"pages\": [");
            for (int j = 0; j < p->page_count; j++) {
                printf("%d%s", p->page_table[j], (j == p->page_count - 1) ? "" : ",");
            }
            printf("]");
            printf("}%s", (i == state->process_count - 1) ? "" : ",");
        }
        printf("]");
    printf("}"); // End currentState
    printf("}\n"); // End main JSON object and flush with newline
}