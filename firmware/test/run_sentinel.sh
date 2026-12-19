#!/bin/sh
set -eu
cd "$(dirname "$0")"
INC="-I../src"

g++ -std=c++17 -Wall -Wextra -Werror $INC \
    test_sentinel_detector.cpp ../src/features/conflict_monitor/sentinel_detector.cpp \
    -o test_sentinel_detector && ./test_sentinel_detector
