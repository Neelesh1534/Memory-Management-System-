#ifndef MEMORY_MANAGER_H
#define MEMORY_MANAGER_H

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <limits.h>

// Max number of pages a process can have
#define MAX_PAGES 4096 
#define MAX_PROCESSES 10 

// --- Data Structures ---

typedef struct {
    char id[64];          
    int page_count;       
    int faults;
    int hits;
    int page_table[MAX_PAGES]; 
} Process;

typedef struct {
    char process_id[64];
    int page_id;
    int load_time;        
} Frame;

typedef struct {
    int total_frames;
    int frame_size_kb;
    int next_time_stamp;  
    Frame *memory;        
    Process processes[MAX_PROCESSES];
    int process_count;
} SystemState;

// --- Function Prototypes ---

SystemState* init_system(int total_memory_kb, int frame_size_kb);
void cleanup_system(SystemState *state);
void reset_system(SystemState *state); // New reset function

int load_process(SystemState *state, const char *process_id, int size_kb);
Process* find_process_c(SystemState *state, const char *process_id);

// Core step function: Returns the frame index used (for JSON reporting)
int step_simulation_c(SystemState *state, const char *algo, const char *process_id, int page_id);

// JSON Serialization (NEW)
void print_json_state(SystemState *state, const char *action, int frame_index, const char* message);

#endif