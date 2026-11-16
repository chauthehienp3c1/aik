package com.fictionmart.payment;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PaymentChargeGetController {
  @GetMapping("/payments/charge")
  public String chargeGet() {
    return "get";
  }
}