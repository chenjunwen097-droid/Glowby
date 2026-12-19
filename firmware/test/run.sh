#!/bin/sh
set -eu
cd "$(dirname "$0")"
INC="-I../src"

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_pcm_features.cpp ../src/features/conflict_monitor/pcm_features.cpp \
    -o test_pcm_features && ./test_pcm_features

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_status_led.cpp ../src/features/status_led/status_led.cpp \
    -o test_status_led && ./test_status_led

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_feature_frontend.cpp ../src/features/conflict_monitor/feature_frontend.cpp \
    -o test_feature_frontend && ./test_feature_frontend

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_conflict_detector.cpp ../src/features/conflict_monitor/conflict_detector.cpp \
    -o test_conflict_detector && ./test_conflict_detector

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_breathing_guidance.cpp \
    ../src/features/breathing_guidance/session.cpp \
    ../src/features/breathing_guidance/render.cpp \
    ../src/features/breathing_guidance/policy.cpp \
    -o test_breathing_guidance && ./test_breathing_guidance

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_mqtt_contract.cpp ../src/features/node_link/contract.cpp \
    ../src/features/node_link/event_buffer.cpp \
    ../src/features/node_link/mqtt_codec.cpp \
    -o test_mqtt_contract && ./test_mqtt_contract
