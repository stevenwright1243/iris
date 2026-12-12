# Pie's speech engine: transcribe.cpp (the engine Iris's PC app uses, and the
# Handy dictation app's), built for the phone, plus pie_speech.c, the bridge
# Kotlin calls (speech/NativeSpeech.kt). Gradle runs this through the NDK
# (app/build.gradle.kts, `externalNativeBuild`), always optimised: ggml
# unoptimised is many times slower.
cmake_minimum_required(VERSION 3.22)
# Optimised even in a debug build of the app (Gradle asks for Release too).
set(CMAKE_BUILD_TYPE Release CACHE STRING "" FORCE)
project(pie_speech C CXX)

# transcribe.cpp's source, a git submodule pinned to a release.
set(TRANSCRIBE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../../native/transcribe.cpp")

# Only the library: not its tests, example programs or GPU backends.
set(TRANSCRIBE_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(TRANSCRIBE_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(TRANSCRIBE_METAL OFF CACHE BOOL "" FORCE)
set(TRANSCRIBE_VULKAN OFF CACHE BOOL "" FORCE)

# ggml can't see the phone's processor from the PC, and left alone falls back
# to plain armv8-a, without the dot-product and half-float kernels: several
# times slower (Offline Voice Input's finding, the flags it ships). The S24's
# processor has i8mm too, but on Arm that turns ggml's faster tinyBLAS kernels
# off (transcribe.cpp #194): worth trying only by measuring, so it's a
# setting (Gradle passes PIE_ARM_ARCH to try another).
set(PIE_ARM_ARCH "armv8.2-a+dotprod+fp16" CACHE STRING "The processor features ggml is built for")
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_CPU_ARM_ARCH "${PIE_ARM_ARCH}" CACHE STRING "" FORCE)

# EXCLUDE_FROM_ALL: only what pie_speech needs is built.
add_subdirectory("${TRANSCRIBE_DIR}" transcribe EXCLUDE_FROM_ALL)
# transcribe.cpp finds its own header from the top project's folder
# (CMAKE_SOURCE_DIR, src/CMakeLists.txt), which here is this one: so it's
# told where it really is.
target_include_directories(transcribe PUBLIC "${TRANSCRIBE_DIR}/include")

add_library(pie_speech SHARED pie_speech.c)
target_link_libraries(pie_speech PRIVATE transcribe log)
