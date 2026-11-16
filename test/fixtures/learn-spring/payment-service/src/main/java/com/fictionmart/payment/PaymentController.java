package com.fictionmart.payment;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PaymentController {
  @PostMapping("/payments/charge")
  public PaymentResult charge(@RequestBody PaymentRequest body) {
    return new PaymentResult("CHG-FAKE", "accepted");
  }
}