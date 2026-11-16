package com.fictionmart.order;

public record PaymentChargeRequest(String orderId, int amountCents) {}