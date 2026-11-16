package com.fictionmart.order;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;

@FeignClient(name = "payment-service", url = "http://payment-service")
public interface PaymentClient {
  @PostMapping("/payments/charge")
  PaymentChargeResult charge(PaymentChargeRequest body);
}