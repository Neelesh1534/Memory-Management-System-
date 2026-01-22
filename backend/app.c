// app.c (C CLI Wrapper)
#include "C:\Users\ANANYA\mmsp-2\mmsp\backend\manager_manager.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

// Global state pointer for C (persists for the duration of one command)
SystemState *global_state = NULL; 

// Simple persistence file name
#define STATE_FILE "simulator_state.dat" 

// --- Persistence Functions (Critical for state management between commands) ---

void save_state(SystemState *state) {
    FILE *f = fopen(STATE_FILE, "wb");
    if (!f) return;
    fwrite(state, sizeof(SystemState), 1, f);
    if (state->memory) {
        fwrite(state->memory, sizeof(Frame), state->total_frames, f);
    }
    // Note: This simple structure assumes MAX_PAGES is enough.
    fclose(f);
}

SystemState* load_state() {
    FILE *f = fopen(STATE_FILE, "rb");
    if (!f) return NULL; // No existing state

    SystemState *state = (SystemState*)malloc(sizeof(SystemState));
    if (!state || fread(state, sizeof(SystemState), 1, f) != 1) {
        if (state) free(state);
        fclose(f);
        return NULL;
    }
    
    // Allocate memory frames and load them
    state->memory = (Frame*)calloc(state->total_frames, sizeof(Frame));
    if (!state->memory || fread(state->memory, sizeof(Frame), state->total_frames, f) != state->total_frames) {
        cleanup_system(state);
        fclose(f);
        return NULL;
    }
    fclose(f);
    return state;
}

// --- Main Execution Logic ---

int main() {
    // 1. Load previous state or initialize
    global_state = load_state();

    char line[512];
    if (fgets(line, sizeof(line), stdin) == NULL) {
        if (global_state) cleanup_system(global_state);
        return 0;
    }
    
    // Tokenize the command string
    char *token = strtok(line, " \n\r");
    if (!token) {
        if (global_state) cleanup_system(global_state);
        return 0;
    }

    char command[10];
    strcpy(command, token);
    int frame_index = -1;
    char action[10] = "n/a";
    char message[100];
    strcpy(message, "Command executed successfully.");

    // --- Command Parsing and Execution ---

    if (strcmp(command, "INIT") == 0) {
        int total_mem = atoi(strtok(NULL, " "));
        int frame_size = atoi(strtok(NULL, " "));
        
        if (global_state) cleanup_system(global_state);
        global_state = init_system(total_mem, frame_size);
        strcpy(message, "System initialized. Memory allocated.");

    } else if (strcmp(command, "LOAD") == 0) {
        char *p_id = strtok(NULL, " ");
        int size = atoi(strtok(NULL, " "));
        
        // This resets state to prepare for new processes (as in JS logic)
        reset_system(global_state); 
        load_process(global_state, p_id, size);
        sprintf(message, "Process %s loaded.", p_id);

    } else if (strcmp(command, "STEP") == 0) {
        char *p_id = strtok(NULL, " ");
        int page_id = atoi(strtok(NULL, " "));
        char *algo = strtok(NULL, " ");
        
        int old_faults = find_process_c(global_state, p_id)->faults;
        frame_index = step_simulation_c(global_state, algo, p_id, page_id);
        int new_faults = find_process_c(global_state, p_id)->faults;

        if (new_faults > old_faults) {
            strcpy(action, "fault");
            sprintf(message, "%s Step: Page Fault for P:%s/Pg:%d.", algo, p_id, page_id);
        } else {
            strcpy(action, "hit");
            sprintf(message, "%s Step: Page Hit for P:%s/Pg:%d.", algo, p_id, page_id);
        }
    } else if (strcmp(command, "RESET") == 0) {
        reset_system(global_state);
        strcpy(message, "Simulation state reset.");
    }

    // 2. Print JSON Output and Save State
    print_json_state(global_state, action, frame_index, message);
    save_state(global_state); 
    
    // 3. Cleanup and Exit
    cleanup_system(global_state);
    return 0;
}