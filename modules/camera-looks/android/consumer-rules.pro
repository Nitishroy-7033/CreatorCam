# WebRTC (remote mic, OBS stream): its native code finds these classes by name, so R8 must keep them.
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
-keep class org.jni_zero.** { *; }
-dontwarn org.jni_zero.**
