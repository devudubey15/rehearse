package com.rehearse.features.voice;

/** One line as audio: its bytes and content type. */
public record Audio(byte[] bytes, String contentType) {
}
