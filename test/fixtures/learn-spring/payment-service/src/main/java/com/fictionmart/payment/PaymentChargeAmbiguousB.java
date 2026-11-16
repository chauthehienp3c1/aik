package com.fictionmart.payment;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PaymentChargeAmbiguousB {
  @PostMapping("/payments/charge-ambiguous")
  public String chargeAmbiguousB() {
    return "b";
  }
}