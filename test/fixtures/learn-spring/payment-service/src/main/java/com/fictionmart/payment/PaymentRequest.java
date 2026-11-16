package com.fictionmart.payment;

public record PaymentRequest(String orderId, int amountCents) {}