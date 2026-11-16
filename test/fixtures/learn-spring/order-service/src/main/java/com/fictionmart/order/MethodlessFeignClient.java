package com.fictionmart.order;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.RequestMapping;

@FeignClient(name = "payment-service", url = "http://payment-service")
public interface MethodlessFeignClient {
  @RequestMapping("/catalog/methodless")
  String methodless();
}