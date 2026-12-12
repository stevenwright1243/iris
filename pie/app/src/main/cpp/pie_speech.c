// The bridge between Kotlin (speech/NativeSpeech.kt) and transcribe.cpp's C
// interface (include/transcribe.h): open a model, hear some speech, close it.
// JNI, Java's way of calling C: each function's name is the Kotlin class's
// full name and the function's, and `env` is how C talks back to Kotlin
// (making strings and arrays, throwing exceptions).
#include <jni.h>
#include <android/log.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "transcribe.h"

#define TAG "Pie/engine"

// The engine's own messages, into Android's log (logcat).
static void say(transcribe_log_level level, const char *message, void *userdata) {
    (void)userdata;
    int priority = ANDROID_LOG_INFO;
    if (level == TRANSCRIBE_LOG_LEVEL_ERROR) priority = ANDROID_LOG_ERROR;
    if (level == TRANSCRIBE_LOG_LEVEL_WARN) priority = ANDROID_LOG_WARN;
    if (level == TRANSCRIBE_LOG_LEVEL_DEBUG) priority = ANDROID_LOG_DEBUG;
    __android_log_write(priority, TAG, message);
}

// Throws an IOException in Kotlin: what failed, and the engine's reason.
static void fail(JNIEnv *env, const char *what, int status) {
    char text[256];
    snprintf(text, sizeof text, "%s (%s)", what, transcribe_status_string(status));
    jclass io = (*env)->FindClass(env, "java/io/IOException");
    if (io != NULL) (*env)->ThrowNew(env, io, text);
}

// Loads the model at `path` and opens a session on it, with `threads`
// threads; its handle, which Kotlin keeps as a number. The model's file is
// memory-mapped (the engine's default): Android counts mapped pages as the
// file's, not the app's, so its low-memory killer is less quick to end Pie.
JNIEXPORT jlong JNICALL
Java_io_github_stevenwright1243_pie_speech_NativeSpeech_open(JNIEnv *env, jclass type, jstring path,
                                                             jint threads) {
    (void)type;
    static int started = 0;
    if (!started) {
        transcribe_log_set(say, NULL);
        transcribe_init_backends_default();
        started = 1;
    }
    struct transcribe_model_load_params load;
    transcribe_model_load_params_init(&load);
    load.backend = TRANSCRIBE_BACKEND_CPU;
    struct transcribe_session_params params;
    transcribe_session_params_init(&params);
    params.n_threads = threads;

    const char *file = (*env)->GetStringUTFChars(env, path, NULL);
    if (file == NULL) return 0; // Out of memory: Kotlin has its exception.
    struct transcribe_session *session = NULL;
    transcribe_status status = transcribe_open(file, &load, &params, &session);
    (*env)->ReleaseStringUTFChars(env, path, file);
    if (status != TRANSCRIBE_OK) {
        fail(env, "The speech model wouldn't load", status);
        return 0;
    }
    return (jlong)(intptr_t)session;
}

// The text heard in `samples` (16 kHz, one channel, -1 to 1), as UTF-8
// bytes: Kotlin turns them into a string, as JNI's own strings garble
// anything outside the commonest characters (emoji).
JNIEXPORT jbyteArray JNICALL
Java_io_github_stevenwright1243_pie_speech_NativeSpeech_run(JNIEnv *env, jclass type, jlong handle,
                                                            jfloatArray samples) {
    (void)type;
    struct transcribe_session *session = (struct transcribe_session *)(intptr_t)handle;
    jsize count = (*env)->GetArrayLength(env, samples);
    jfloat *pcm = (*env)->GetFloatArrayElements(env, samples, NULL);
    if (pcm == NULL) return NULL;
    transcribe_status status = transcribe_run(session, pcm, count, NULL);
    // JNI_ABORT: the samples weren't changed, so nothing is copied back.
    (*env)->ReleaseFloatArrayElements(env, samples, pcm, JNI_ABORT);
    // Cut short (it went round in circles): what it had by then will do, as
    // on the PC (pc/src/speech-child.ts).
    int cut_short = status == TRANSCRIBE_ERR_OUTPUT_TRUNCATED || status == TRANSCRIBE_ERR_OUTPUT_REPETITION;
    if (status != TRANSCRIBE_OK && !cut_short) {
        fail(env, "The speech engine failed", status);
        return NULL;
    }
    const char *text = transcribe_full_text(session);
    if (text == NULL) text = "";
    jsize length = (jsize)strlen(text);
    jbyteArray bytes = (*env)->NewByteArray(env, length);
    if (bytes != NULL) (*env)->SetByteArrayRegion(env, bytes, 0, length, (const jbyte *)text);
    return bytes;
}

// Frees the session and the model it loaded.
JNIEXPORT void JNICALL
Java_io_github_stevenwright1243_pie_speech_NativeSpeech_close(JNIEnv *env, jclass type, jlong handle) {
    (void)env;
    (void)type;
    transcribe_session_free((struct transcribe_session *)(intptr_t)handle);
}
